/* ═══════════════════════════════════════════════════════════════
   cloud-sync.js — the ONE place the app talks to Supabase.

   Everything else (app.js, admin.js) only calls the
   functions below, so the database layer can be swapped again in
   the future by replacing just this file.

   Needs: supabase-config.js (your URL + anon key) and the
   supabase-js library (loaded from the CDN in each HTML page).
   Tables / security rules: supabase-schema.sql.
═══════════════════════════════════════════════════════════════ */
const CloudSync = {
  _supabase: true,
  _offline: false,           /* kept for older code that still checks it */
  _sb: null, _dead: false,
  _isAdmin: false, _adminInfo: null, _studentPoll: null,
  lastError: null,           /* { code, message } of the most recent failed write */
  _cache: {},                /* table -> { id: record } — what the screens read from */
  _ready: {},                /* table -> true once its first load finished */
  _listeners: {},            /* table -> function that stops its live feed */
  _busN: 0, _busPending: null, _dropped: false, _stampsOK: null, _stampSince: '', _stampChan: null, _listenNames: [], _myCode: '', _rateLimited: false,
  _pendingWatch: {},         /* table -> in-flight watch() promise (shared) */
  _extraCbs: {},             /* table -> extra callbacks */
  _queryListeners: {},
  _sent: {},                 /* "table/id" -> JSON text of the last copy we SAVED (see setDoc) */
  _failed: new Set(),
  _srvName: {},              /* code -> the name the SERVER holds (see _claimName) */
  _suspendedSelf: {},        /* code -> true when the server says this student is suspended */
  _outbox: {},               /* "table/id" -> { name, id, data } — student writes waiting for a connection */
  _outboxLoaded: false, _flushing: false, _lastResync: 0,
  _DOC_TABLES: ['course_content', 'course_textbook', 'course_qbank'],  /* loaded one course at a time, saved on the device */

  /* Every table the app uses — Export walks this list. */
  COLLECTIONS: ['meta','students','departments','faculties','admin_extra_courses','course_overrides',
    'course_content','course_textbook','course_qbank','student_scores','quiz_reviews',
    'student_pdf_usage','student_pdf_history','student_ai_sessions',
    'submissions','course_lookups'],
  _PRIME: ['meta','students','departments','faculties','admin_extra_courses','course_overrides'], /* small tables: remember what the server already has */
  /* tables that expose a real column for live filtering with watchQuery(): { table: { field: column } } (none at the moment) */
  _QUERY_COLS: {},

  backendName() { return 'supabase'; },
  isConfigured() { const c = window.SupabaseConfig || {}; return !!(c.url && c.anonKey && window.supabase && window.supabase.createClient); },

  init() {
    const cfg = window.SupabaseConfig || {};
    if (!this.isConfigured()) {
      this._dead = true;
      console.error('[CloudSync] Supabase is not configured — fill in supabase-config.js.');
      const show = () => {
        if (document.getElementById('sb-missing')) return;
        const d = document.createElement('div'); d.id = 'sb-missing';
        d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99999;background:#b91c1c;color:#fff;padding:10px 14px;font:600 13px system-ui;text-align:center';
        d.textContent = '⚠ Supabase is not set up yet — open supabase-config.js and paste your Project URL and anon key.';
        document.body.appendChild(d);
      };
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
      return;
    }
    this._sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'oou-sb-auth' },
    });
    this._startBackground();
  },

  /* ═══════════════ OFFLINE MODE ═══════════════
     • Every table the app loads is saved on the device (IndexedDB). On the next start the
       app opens INSTANTLY from that saved copy — no internet needed — and quietly refreshes
       in the background when a connection exists.
     • Course content (notes / textbook / question bank) is saved per course the first time it
       is opened (or pre-loaded in the background), so opened courses keep working offline.
     • Things a student does while offline (quiz scores, quiz reviews, reading progress …) are
       kept in an outbox on the device and sent automatically when the connection returns.
     • When the connection returns (or the app is reopened, or every few minutes), everything
       is re-synced so admin updates arrive on their own. */
  _idbP: null,
  _idb() {
    if (this._idbP) return this._idbP;
    this._idbP = new Promise(resolve => {
      try {
        const rq = indexedDB.open('oou-sync', 1);
        rq.onupgradeneeded = () => { const d = rq.result; ['snap', 'docs', 'outbox'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); }); };
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return this._idbP;
  },
  async _kvGet(store, key) {
    const db = await this._idb(); if (!db) return undefined;
    return new Promise(res => { try { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => res(r.result); r.onerror = () => res(undefined); } catch (e) { res(undefined); } });
  },
  async _kvPut(store, key, val) {
    const db = await this._idb(); if (!db) return false;
    return new Promise(res => { try { const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(val, key); t.oncomplete = () => res(true); t.onerror = () => res(false); } catch (e) { res(false); } });
  },
  async _kvDel(store, key) {
    const db = await this._idb(); if (!db) return false;
    return new Promise(res => { try { const t = db.transaction(store, 'readwrite'); t.objectStore(store).delete(key); t.oncomplete = () => res(true); t.onerror = () => res(false); } catch (e) { res(false); } });
  },
  _snapTimers: {},
  _snapSoon(name) {                       /* save a table to the device (debounced) */
    if (name.startsWith('chat_') || (name === 'students' && !this._isAdmin) || this._DOC_TABLES.includes(name)) return;
    clearTimeout(this._snapTimers[name]);
    this._snapTimers[name] = setTimeout(() => this._kvPut('snap', name, { at: Date.now(), data: this._cache[name] || {} }), 1500);
  },
  _isNetError(e, timedOut) { return !!timedOut || /failed to fetch|networkerror|network request|load failed|timed out|fetch/i.test(String(e && (e.message || e))); },

  _startBackground() {
    if (this._bgStarted) return; this._bgStarted = true;
    this._outboxLoad();
    /* v2.9.3: realtime channels already keep every watched table current, so the old "re-download everything every 5 minutes" is gone.
       A FULL refresh now happens only when events could have been missed (connection came back, or the page was hidden 10+ minutes);
       otherwise the periodic pass just sends any waiting offline writes. */
    window.addEventListener('online', () => { this._dropped = false; this.resync(true); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { this._hiddenAt = Date.now(); return; }
      const away = this._hiddenAt ? Date.now() - this._hiddenAt : 0;
      if (away > 10 * 60 * 1000) this.resync(true);
      else if (Date.now() - this._lastResync > 60000) this.resync(false);
    });
    setInterval(() => { if (navigator.onLine !== false && document.visibilityState === 'visible') this.resync(false); }, 5 * 60 * 1000);
    window.addEventListener('online', () => this._pill());
    window.addEventListener('offline', () => this._pill());
    this._pill();
  },
  /* small status badge: offline / syncing */
  _pill() {
    const n = Object.keys(this._outbox).length, off = navigator.onLine === false;
    let el = document.getElementById('sync-pill');
    if (!off && !n && !this._flushing) { if (el) el.remove(); return; }
    if (!document.body) return;
    if (!el) {
      el = document.createElement('div'); el.id = 'sync-pill';
      el.style.cssText = 'position:fixed;left:12px;bottom:84px;z-index:9000;padding:7px 12px;border-radius:999px;font:700 11.5px system-ui;background:rgba(15,23,42,.92);color:#fde68a;border:1px solid rgba(253,230,138,.35);box-shadow:0 4px 18px rgba(0,0,0,.4);pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = off ? `📴 Offline — your saved content still works${n ? ` · ${n} change${n > 1 ? 's' : ''} will sync later` : ''}` : (this._flushing ? '⟳ Syncing…' : `⟳ ${n} change${n > 1 ? 's' : ''} waiting to sync`);
  },
  async _outboxLoad() {
    if (this._outboxLoaded) return; this._outboxLoaded = true;
    const saved = await this._kvGet('outbox', 'all');
    if (saved && typeof saved === 'object') { this._outbox = { ...saved, ...this._outbox }; this._pill(); if (Object.keys(this._outbox).length) setTimeout(() => this.resync(), 3000); }
  },
  _outboxSave() { this._kvPut('outbox', 'all', this._outbox); this._pill(); },
  async flushOutbox() {
    if (this._flushing || this._dead) return;
    const keys = Object.keys(this._outbox); if (!keys.length) return;
    this._flushing = true; this._pill();
    try {
      for (const k of keys) {
        const it = this._outbox[k]; if (!it) continue;
        delete this._outbox[k];                               /* setDoc re-queues it if the network is still down */
        const ok = await this.setDoc(it.name, it.id, it.data);
        if (!ok && !this._outbox[k]) this._outbox[k] = it;    /* hard failure (not a network problem): keep it, try later */
        if (this._outbox[k]) break;                           /* still offline — stop and wait */
      }
    } finally { this._flushing = false; this._outboxSave(); }
  },
  /* Bring everything up to date: sign in again if needed, send queued changes, refresh every loaded table. */
  async resync(full) {
    if (this._dead || navigator.onLine === false || this._resyncing) return;
    this._resyncing = true; this._lastResync = Date.now();
    try {
      const { data: { session } } = await this._sb.auth.getSession();
      if (!session) await this.signInStudent();
      await this.flushOutbox();
      if (!full) { await this._stampCatchUp(); return; }
      for (const name of Object.keys(this._ready)) {
        if (name.startsWith('chat_') || this._DOC_TABLES.includes(name) || (name === 'students' && !this._isAdmin)) continue;
        await this._refresh(name);
      }
      for (const code of Object.keys(this._studentSeen || {})) await this.lookupStudent(code);
      for (const k of Object.keys(this._docSeen || {})) { const [n, id] = k.split('/'); await this._revalidateDoc(n, id); }
    } catch (e) { console.warn('[CloudSync] resync:', e); }
    finally { this._resyncing = false; this._pill(); }
  },
  async _refresh(name) {
    const data = await this._fetchAll(name);
    if (!data) return;                                         /* offline / failed — keep what we have */
    const before = JSON.stringify(this._cache[name] || {});
    if (before === JSON.stringify(data)) return;
    this._cache[name] = data;
    if (this._PRIME.includes(name)) Object.keys(data).forEach(id => { try { this._sent[`${name}/${id}`] = JSON.stringify(data[id]); } catch (e) {} });
    this._snapSoon(name);
    this._fireExtraListeners(name, data);
  },

  /* ── Connection-quality tracking + error hooks (used by the "slow connection" banner) ── */
  _errorHandlers: [], _qualityHandlers: [], _quality: 'good', _recentTimeouts: 0, _recentSuccesses: 0,
  onError(fn) { this._errorHandlers.push(fn); },
  onQualityChange(fn) { this._qualityHandlers.push(fn); },
  getQuality() { return this._quality; },
  _reportError(op, target, error, timedOut) {
    this._errorHandlers.forEach(fn => { try { fn({ op, target, error, timedOut }); } catch (e) { console.error(e); } });
    this._trackQuality(timedOut ? 'timeout' : 'error');
  },
  _reportSuccess() { this._trackQuality('success'); },
  _trackQuality(kind) {
    if (kind === 'success') { this._recentSuccesses++; this._recentTimeouts = Math.max(0, this._recentTimeouts - 1); }
    else if (kind === 'timeout') { this._recentTimeouts++; }
    const next = this._recentTimeouts >= 2 ? 'offline' : this._recentTimeouts === 1 ? 'slow' : 'good';
    if (next !== this._quality) {
      this._quality = next;
      this._qualityHandlers.forEach(fn => { try { fn(next); } catch (e) { console.error(e); } });
    }
  },
  /* Nothing may hang forever on a bad connection — every call is wrapped in this. */
  _withTimeout(promise, ms, onTimeout) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return; settled = true;
        if (onTimeout) resolve(onTimeout()); else reject(new Error('Timed out — check your connection and try again.'));
      }, ms);
      promise.then(
        v => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
        e => { if (!settled) { settled = true; clearTimeout(timer); reject(e); } });
    });
  },

  /* ── SIGN-IN ──
     Students: a silent anonymous session (no password, nothing to type).
     Staff: real email + password, checked by Supabase, and the account must
     be listed in the `admins` table. */
  isAdminSession() { return this._isAdmin; },
  adminInfo() { return this._adminInfo; },
  async signInStudent() {
    if (this._dead) return false;
    try {
      const { data: { session } } = await this._withTimeout(this._sb.auth.getSession(), 8000);
      if (session) { await this.checkAdmin(); return true; }
      const { error } = await this._withTimeout(this._sb.auth.signInAnonymously(), 12000);
      if (error) { console.error('[Supabase] anonymous sign-in failed:', error.message); return false; }
      return true;
    } catch (e) { console.error('[Supabase] sign-in failed/timed out:', e); return false; }
  },
  async checkAdmin() {
    this._isAdmin = false; this._adminInfo = null;
    try {
      const { data: { session } } = await this._sb.auth.getSession();
      if (!session || session.user.is_anonymous) return null;
      const { data, error } = await this._sb.from('admins').select('role,display_name').eq('user_id', session.user.id).maybeSingle();
      if (error || !data) return null;
      this._isAdmin = true;
      this._adminInfo = { role: data.role, name: data.display_name || session.user.email, email: session.user.email };
      return this._adminInfo;
    } catch (e) { return null; }
  },
  isSuspended(code) { return !!this._suspendedSelf[code]; },
  async staffLogin(email, password) {
    if (this._dead) return { ok: false, error: 'Supabase is not configured.' };
    try {
      const { error } = await this._withTimeout(this._sb.auth.signInWithPassword({ email, password }), 15000);
      if (error) return { ok: false, error: error.message };
      const info = await this.checkAdmin();
      if (!info) { await this._sb.auth.signOut(); return { ok: false, error: 'This account is not an admin.' }; }
      return { ok: true, ...info };
    } catch (e) { return { ok: false, error: e.message || 'Network problem' }; }
  },
  async restoreAdmin() { await this.signInStudent(); return this._isAdmin ? this._adminInfo : null; },
  signOut() { this._isAdmin = false; this._adminInfo = null; if (this._sb) this._sb.auth.signOut().catch(() => {}); },

  /* ── READING ── */
  async _fetchAll(name) {
    const out = {}; let from = 0;
    for (;;) {
      const { data, error } = await this._sb.from(name).select('id,data').range(from, from + 999);
      if (error) { console.warn(`[CloudSync] read "${name}" failed:`, error.message); return null; }
      (data || []).forEach(r => { out[r.id] = r.data; });
      if (!data || data.length < 1000) break;
      from += 1000;
    }
    return out;
  },
  async fetchCollection(name) { return this._dead ? {} : ((await this._fetchAll(name)) || {}); },

  watch(name, onUpdate) {
    if (this._ready[name]) { if (onUpdate) this._extraListeners(name, onUpdate); return Promise.resolve(this._cache[name]); }
    if (this._pendingWatch[name]) { if (onUpdate) this._extraListeners(name, onUpdate); return this._pendingWatch[name]; }
    this._cache[name] = this._cache[name] || {};
    /* Private list: a student's browser never downloads the whole student table (see lookupStudent). */
    if (this._dead || (name === 'students' && !this._isAdmin)) {
      this._ready[name] = true; if (onUpdate) this._extraListeners(name, onUpdate);
      return Promise.resolve(this._cache[name]);
    }
    const isChat = name.startsWith('chat_');
    const promise = new Promise(async resolve => {
      let loaded = false; const buf = [];
      const apply = p => {
        const c = (this._cache[name] = this._cache[name] || {});
        const id = (p.eventType === 'DELETE' ? p.old : p.new).id;
        if (p.eventType === 'DELETE') { delete c[id]; delete this._sent[`${name}/${id}`]; }
        else { c[id] = p.new.data; if (!isChat) this._sent[`${name}/${id}`] = JSON.stringify(p.new.data); }
        this._snapSoon(name);
        this._fireExtraListeners(name, c); if (onUpdate) onUpdate(c);
      };
      this._busOn(name, p => { loaded ? apply(p) : buf.push(p); });
      this._listeners[name] = () => {};
      const finish = (data, fromNet) => {
        this._cache[name] = data; this._ready[name] = true; loaded = true;
        if (fromNet) {
          if (this._PRIME.includes(name)) Object.keys(data).forEach(id => { try { this._sent[`${name}/${id}`] = JSON.stringify(data[id]); } catch (e) {} });
          buf.forEach(apply); this._snapSoon(name);
        }
        this._fireExtraListeners(name, data); if (onUpdate) onUpdate(data);
      };
      /* Students open from the copy saved on the device (instant, works offline); admins always want fresh data. */
      const snap = isChat ? null : await this._kvGet('snap', name);
      if (snap && snap.data && !this._isAdmin) {
        finish(snap.data, false); resolve(snap.data);
        this._fetchAll(name).then(net => { if (net) { const same = JSON.stringify(net) === JSON.stringify(this._cache[name]); this._cache[name] = net; if (!same) { this._snapSoon(name); this._fireExtraListeners(name, net); if (onUpdate) onUpdate(net); } } });
        return;
      }
      const net = await this._fetchAll(name);
      if (net) { finish(net, true); resolve(net); }
      else if (snap && snap.data) { finish(snap.data, false); resolve(snap.data); }   /* offline admin: show last saved copy */
      else { finish({}, false); resolve({}); }
    });
    const guarded = this._withTimeout(promise, 10000, () => this._cache[name] || {});
    this._pendingWatch[name] = guarded;
    guarded.finally(() => { delete this._pendingWatch[name]; });
    return guarded;
  },
  /* ── v2.9.5: ONE shared live channel ───────────────────────────────────────────────────────────────
     Every table that asks for live updates in the same moment shares a single connection (was one connection per table).
     When a connection drops and comes back, the affected tables are re-checked once, so nothing is missed (v2.9.4 had no such catch-up). */
  _busOn(table, handler) {
    if (!this._busPending) {
      const pend = { chan: this._sb.channel('rt_bus_' + (++this._busN)), tables: [] };
      this._busPending = pend;
      setTimeout(() => { this._busPending = null; pend.chan.subscribe(st => this._onChanStatus(st, pend.tables)); }, 0);
    }
    this._busPending.chan.on('postgres_changes', { event: '*', schema: 'public', table }, handler);
    this._busPending.tables.push(table);
  },
  _onChanStatus(status, tables) {
    if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') { this._dropped = true; return; }
    if (status === 'SUBSCRIBED' && this._dropped) {
      this._dropped = false;
      setTimeout(() => this._reconcile(tables), 400);
    }
  },
  /* Catch up on anything that changed while the live connection was down. */
  async _reconcile(tables) {
    if (this._dead || navigator.onLine === false) return;
    try {
      for (const t of (tables || [])) { if (this._ready[t] && !this._DOC_TABLES.includes(t) && !(t === 'students' && !this._isAdmin) && t !== 'sync_stamps') await this._refresh(t); }
      await this._stampCatchUp();
    } catch (e) {}
  },

  /* ── Change signals ("stamps"): a tiny table the database bumps whenever a course or a student's access changes.
     Students listen to it INSTEAD of receiving every full course row. Needs 34a-batch1-additive.sql; without it the
     old per-table listening below is used automatically. ── */
  async _initStamps() {
    if (this._stampsOK !== null || this._stampsProbing || this._dead || this._isAdmin) return;
    this._stampsProbing = true;
    try {
      const { error } = await this._withTimeout(this._sb.from('sync_stamps').select('id').limit(1), 8000);
      if (error) throw error;
      this._stampsOK = true;
    } catch (e) { this._stampsOK = false; this._stampsProbing = false; this._legacyListen(); return; }
    this._stampsProbing = false;
    try { this._stampSince = (await this._kvGet('snap', 'stamp_since')) || ''; } catch (e) {}
    this._stampChan = this._sb.channel('rt_stamps')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sync_stamps' }, p => { if (p.new && p.new.id) this._onStamp(p.new); })
      .subscribe(st => this._onChanStatus(st, ['sync_stamps']));
    this._stampCatchUp();
  },
  async _stampCatchUp() {
    if (!this._stampsOK || this._dead || navigator.onLine === false) return;
    try {
      let q = this._sb.from('sync_stamps').select('id,v,updated_at').order('updated_at', { ascending: true }).limit(500);
      if (this._stampSince) q = q.gt('updated_at', this._stampSince);
      const { data, error } = await this._withTimeout(q, 10000);
      if (error || !data) return;
      data.forEach(r => this._onStamp(r, true));
    } catch (e) {}
  },
  _onStamp(row, quiet) {
    if (row.updated_at && row.updated_at > this._stampSince) { this._stampSince = row.updated_at; this._kvPut('snap', 'stamp_since', this._stampSince); }
    const id = String(row.id || '');
    if (id.startsWith('course:')) {
      const code = id.slice(7);
      this._DOC_TABLES.forEach(t => { if (this._docSeen[`${t}/${code}`]) this._revalidateDoc(t, code); });   /* only courses this student actually has open/loaded */
    } else if (id.startsWith('student:') && this._myCode && id === 'student:' + this._myCode) {
      this._selfRefresh();
    }
  },
  async _selfRefresh() {
    const code = this._myCode; if (!code) return; this._lastSelf = Date.now();
    const before = JSON.stringify((this._cache.students || {})[code]);
    const rec = await this.lookupStudent(code);
    if (rec && JSON.stringify(rec) !== before) this._fireExtraListeners('students', this._cache.students);
  },
  _legacyListen() {
    this._listenNames.forEach(name => {
      if (this._listeners['listen_' + name]) return;
      const chan = this._sb.channel('lt_' + name).on('postgres_changes', { event: '*', schema: 'public', table: name }, p => {
        const cache = (this._cache[name] = this._cache[name] || {}); const id = (p.eventType === 'DELETE' ? p.old : p.new).id, key = `${name}/${id}`;
        if (this._docSeen[key] === undefined && cache[id] === undefined) return;    /* never loaded on this device — ignore */
        if (p.eventType === 'DELETE') { delete cache[id]; this._kvDel('docs', key); } else { cache[id] = p.new.data; this._kvPut('docs', key, { at: Date.now(), data: p.new.data }); }
        this._fireExtraListeners(name, cache);
      }).subscribe(st => this._onChanStatus(st, [name]));
      this._listeners['listen_' + name] = () => this._sb.removeChannel(chan);
    });
  },

  _extraListeners(name, cb) {
    this._extraCbs[name] = this._extraCbs[name] || [];
    if (!this._extraCbs[name].includes(cb)) this._extraCbs[name].push(cb);
  },
  _fireExtraListeners(name, data) {
    (this._extraCbs[name] || []).forEach(cb => { try { cb(data); } catch (e) { console.error(e); } });
  },
  /* Put a value in the in-memory copy WITHOUT writing it to the server (used for server-owned numbers such as today's AI count). */
  cacheDocLocal(name, id, data) { (this._cache[name] = this._cache[name] || {})[id] = data; },
  /* Instant reads from the in-memory copy (valid after the matching watch() finished once). */
  getAll(name) { return this._cache[name] || {}; },
  getDoc(name, id) { return (this._cache[name] || {})[id]; },
  isReady(name) { return !!this._ready[name]; },

  /* One record at a time (used for course content). Students: saved copy first (instant, offline),
     then refreshed from the server. Admins: server first, saved copy only if offline. */
  _docSeen: {},
  /* A direct read from the server (never the saved/cached copy). Throws on a network/server error. */
  async getLiveDoc(name, id) {
    const { data, error } = await this._withTimeout(this._sb.from(name).select('data').eq('id', id).maybeSingle(), 12000);
    if (error) throw error;
    return data ? data.data : null;
  },
  async getDocAsync(name, id) {
    const cache = (this._cache[name] = this._cache[name] || {});
    const key = `${name}/${id}`;
    if (cache[id] !== undefined) { this._docSeen[key] = 1; return cache[id]; }
    if (this._dead) return undefined;
    const isDoc = this._DOC_TABLES.includes(name);
    const snap = isDoc ? await this._kvGet('docs', key) : undefined;
    if (snap !== undefined && !this._isAdmin) {
      cache[id] = snap.data; this._docSeen[key] = 1;
      this._revalidateDoc(name, id);                                   /* quietly refresh in the background */
      return snap.data;
    }
    try {
      const { data, error } = await this._withTimeout(this._sb.from(name).select('data').eq('id', id).maybeSingle(), 12000);
      if (error) throw error;
      this._docSeen[key] = 1;
      if (data) { cache[id] = data.data; if (isDoc) this._kvPut('docs', key, { at: Date.now(), data: data.data }); return data.data; }
      if (isDoc) this._kvDel('docs', key);
      return undefined;
    } catch (e) {
      if (snap !== undefined) { cache[id] = snap.data; return snap.data; }  /* offline admin */
      console.warn(`[CloudSync] getDocAsync ${key}:`, e.message || e);
    }
    return undefined;
  },
  async _revalidateDoc(name, id) {
    if (navigator.onLine === false || this._dead) return;
    const key = `${name}/${id}`;
    try {
      const { data, error } = await this._withTimeout(this._sb.from(name).select('data').eq('id', id).maybeSingle(), 12000);
      if (error) return;
      const cache = (this._cache[name] = this._cache[name] || {});
      if (data) {
        if (JSON.stringify(cache[id]) !== JSON.stringify(data.data)) { cache[id] = data.data; this._kvPut('docs', key, { at: Date.now(), data: data.data }); this._fireExtraListeners(name, cache); }
      } else if (cache[id] !== undefined) { delete cache[id]; this._kvDel('docs', key); this._fireExtraListeners(name, cache); }
    } catch (e) {}
  },
  /* Live "something changed" signal for big tables, WITHOUT downloading the whole table.
     v2.9.5: uses the tiny change-signal table when it exists (34a SQL); the old per-table channels are the fallback. */
  listen(name, cb) {
    this._extraListeners(name, cb);
    if (this._dead) return;
    if (!this._listenNames.includes(name)) this._listenNames.push(name);
    if (this._stampsOK === false && this._listenNames.length) this._legacyListen();
    else this._initStamps();
  },
  /* Just the IDs of a table (cheap) — for "which courses have content". */
  async listIds(name) {
    if (this._dead) return [];
    const ids = []; let from = 0;
    try {
      for (;;) {
        const { data, error } = await this._withTimeout(this._sb.from(name).select('id').range(from, from + 999), 12000);
        if (error) throw error;
        (data || []).forEach(r => ids.push(r.id));
        if (!data || data.length < 1000) break; from += 1000;
      }
      this._kvPut('snap', 'ids_' + name, ids);
      return ids;
    } catch (e) {
      const saved = await this._kvGet('snap', 'ids_' + name);
      return saved || Object.keys(this._cache[name] || {});
    }
  },

  /* Courses whose outline (the "notes" list) actually has entries. Courses created
     empty — e.g. by a bulk SQL insert — have a row but no outline, and are NOT counted. */
  async listContentIds() {
    if (this._dead) return [];
    const ids = []; let from = 0;
    try {
      for (;;) {
        const { data, error } = await this._withTimeout(
          this._sb.from('course_content').select('id').neq('data->>notes', '[]').range(from, from + 999), 12000);
        if (error) throw error;
        (data || []).forEach(r => ids.push(r.id));
        if (!data || data.length < 1000) break; from += 1000;
      }
      this._kvPut('snap', 'ids_course_content_filled', ids);
      return ids;
    } catch (e) {
      const saved = await this._kvGet('snap', 'ids_course_content_filled');
      if (saved) return saved;
      const cached = this._cache.course_content || {};
      return Object.keys(cached).filter(k => cached[k] && Array.isArray(cached[k].notes) && cached[k].notes.length);
    }
  },

  /* One student by exact code (a server function — the full list stays private) */
  async lookupStudent(code) {
    if (this._dead) return null;
    try {
      this._lookupFailed = false; this._rateLimited = false; this._retired = false; this._deviceBlocked = null;
      /* v2.9.7: the seat (device limit) is decided INSIDE the server login. A student browser sends its device id; admins never do. */
      let dev = ''; try { dev = (!this._isAdmin && typeof _deviceId === 'function') ? String(_deviceId() || '') : ''; } catch (e) {}
      let label = ''; try { label = (dev && typeof _deviceLabel === 'function') ? String(_deviceLabel() || '') : ''; } catch (e) {}
      const args = { p_code: code }; if (dev) { args.p_device = dev; if (label) args.p_label = label; }
      let { data: raw, error } = await this._withTimeout(this._sb.rpc('student_login', args), 12000);
      if (error && dev && this._isMissingFn(error)) {
        /* the database has not been upgraded yet (36a not run): ask the old way; the app then falls back to register_device */
        this._legacyServer = true;
        ({ data: raw, error } = await this._withTimeout(this._sb.rpc('student_login', { p_code: code }), 12000));
      }
      if (error) { console.warn('[Supabase] lookup failed:', error.message); this._lookupFailed = true; return null; }
      this._studentSeen = this._studentSeen || {}; this._studentSeen[code] = 1;
      this._rateLimited = false;
      if (raw && raw._rate_limited) { this._rateLimited = true; return null; }
      if (raw && raw._retired) { this._retired = true; this._suspendedSelf[code] = false; this._notifySelfStatus(code); return null; }
      if (raw && raw._device_blocked) { this._deviceBlocked = { max: raw._max || 1 }; this._suspendedSelf[code] = false; this._notifySelfStatus(code); return null; }
      if (raw) {
        const { _suspended, _seat, ...data } = raw;
        if (_seat && !this._isAdmin) this._seatRefresh(code);   /* v2.10.0: see _seatRefresh */
        this._suspendedSelf[code] = !!_suspended;
        this._srvName[code] = (data.name || '').trim();
        (this._cache.students = this._cache.students || {})[code] = data; this._ready.students = true;
        this._kvPut('snap', 'self_' + code, data);               /* so a reload while offline still knows this student */
        return data;
      }
      this._suspendedSelf[code] = false; return null;
    } catch (e) { this._lookupFailed = true; return null; }
  },
  /* v2.10.0: course_overrides are readable only by a session that holds a seat. The app may have read them before login
     (as an anonymous session, which sees none), so read them again now that this browser is seated. Retried on the next lookup if it fails. */
  _seatRefresh(code) {
    this._seatFresh = this._seatFresh || {};
    if (this._seatFresh[code]) return;
    this._seatFresh[code] = true;
    this._fetchAll('course_overrides').then(net => {
      if (!net) { this._seatFresh[code] = false; return; }
      this._cache.course_overrides = net; this._ready.course_overrides = true;
      this._snapSoon('course_overrides'); this._fireExtraListeners('course_overrides', net);
    }).catch(() => { this._seatFresh[code] = false; });
  },
  _isMissingFn(e) { const m = String((e && e.message) || ''); return !!e && (e.code === 'PGRST202' || e.code === '42883' || /could not find the function|does not exist/i.test(m)); },
  /* A retired code / a refused device found while the student is ALREADY inside the app (the app hooks onSelfStatus and signs them out). */
  _notifySelfStatus(code) {
    if (!this._myCode || this._myCode !== code) return;
    try { if (typeof this.onSelfStatus === 'function') this.onSelfStatus({ retired: !!this._retired, deviceBlocked: this._deviceBlocked }); } catch (e) {}
  },
  /* Keeps the signed-in student's own record fresh (expiry / level / entry type changed by admin). */
  trackStudent(code) {
    if (this._isAdmin || !code || this._dead) return;
    this._myCode = code;
    clearInterval(this._studentPoll);
    this._studentPoll = setInterval(() => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;   /* no polling while the app is in the background */
      this._selfRefresh();
    }, 300000);   /* v2.9.5: every 5 min — only a safety net; suspension/expiry changes arrive instantly through the change signals */
    if (!this._selfVisBound) {
      this._selfVisBound = true;
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this._myCode && Date.now() - (this._lastSelf || 0) > 120000) this._selfRefresh(); });
    }
  },

  /* ── Live filtered query (kept as a generic helper; no screen uses it right now) ── */
  watchQuery(name, key, field, value, limit, onUpdate) {
    const lk = `${name}:${key}`;
    if (this._queryListeners[lk]) this._queryListeners[lk]();
    const col = (this._QUERY_COLS[name] || {})[field];
    if (!col || this._dead) { if (!this._dead) console.error('[CloudSync] watchQuery: unsupported field', name, field); return () => {}; }
    const rows = new Map(); let alive = true;
    const emit = () => onUpdate([...rows.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0)).slice(-limit));
    const chan = this._sb.channel(`q_${lk}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: name, filter: `${col}=eq.${value}` }, p => {
        if (!alive) return;
        if (p.eventType === 'DELETE') rows.delete(p.old.id); else rows.set(p.new.id, { id: p.new.id, ...p.new.data });
        emit();
      }).subscribe();
    this._sb.from(name).select('id,data').eq(col, value).order('ts', { ascending: false }).limit(limit)
      .then(({ data, error }) => {
        if (error) { console.error(`[CloudSync] watchQuery ${lk}:`, error.message); return; }
        (data || []).forEach(r => { if (!rows.has(r.id)) rows.set(r.id, { id: r.id, ...r.data }); });
        emit();
      });
    const unsub = () => { alive = false; this._sb.removeChannel(chan); };
    this._queryListeners[lk] = unsub; return unsub;
  },
  stopQuery(name, key) {
    const lk = `${name}:${key}`;
    if (this._queryListeners[lk]) { this._queryListeners[lk](); delete this._queryListeners[lk]; }
  },

  /* ── WRITING ──
     The screen is updated at once (so it feels instant), then saved.
     IMPORTANT: several screens edit the in-memory copy directly and then call
     setDoc. So "nothing changed" is decided by comparing against a text
     snapshot of what we LAST SAVED — never against the live copy (comparing
     against the live copy is what once made new faculties and suspensions
     silently not save). */
  async _write(name, id, data, known) {
    const sb = this._sb, ins = () => sb.from(name).insert({ id, data });
    const upd = () => sb.from(name).update({ data }).eq('id', id).select('id');
    if (known) {
      const r = await upd(); if (r.error) return r.error;
      if (r.data && r.data.length) return null;
      const r2 = await ins(); return r2.error || null;
    }
    const r = await ins(); if (!r.error) return null;
    if (r.error.code !== '23505') return r.error;
    const r2 = await upd(); if (r2.error) return r2.error;
    return (r2.data && r2.data.length) ? null : { code: '42501', message: 'permission denied' };
  },
  async setDoc(name, id, data) {
    if (this._dead) return false;
    const cache = (this._cache[name] = this._cache[name] || {});
    const key = `${name}/${id}`, prev = cache[id];
    if (name === 'students' && !this._isAdmin) return this._claimName(id, data);
    let snap; try { snap = JSON.stringify(data); } catch (e) { return false; }
    if (this._sent[key] === snap && !this._failed.has(key)) { cache[id] = data; return true; } /* identical to what is already saved */
    cache[id] = data;
    try {
      const err = await this._withTimeout(this._write(name, id, data, prev !== undefined), 15000, () => ({ message: 'Timed out', timeout: true }));
      if (err) throw err;
      this._failed.delete(key); this._sent[key] = snap; this._reportSuccess(); this.lastError = null;
      if (this._DOC_TABLES.includes(name)) this._kvPut('docs', key, { at: Date.now(), data });
      if (this._outbox[key]) { delete this._outbox[key]; this._outboxSave(); }
      return true;
    } catch (e) {
      this._failed.add(key); delete this._sent[key];
      const timedOut = !!e?.timeout || e?.message?.includes('Timed out');
      /* No connection? Keep the change on this device and send it automatically later (students only). */
      if (!this._isAdmin && !name.startsWith('chat_') && name !== 'students' && this._isNetError(e, timedOut)) {
        this._outbox[key] = { name, id, data }; this._outboxSave(); this._failed.delete(key);
        return true;
      }
      console.error(`[CloudSync] setDoc("${key}") failed:`, e);
      this._reportError('save', key, e, timedOut);
      this.lastError = { code: e?.code || (timedOut ? 'timeout' : null), message: e?.message || String(e) };
      return false;
    }
  },
  async updateDoc(name, id, partial) {
    const cur = (await this.getDocAsync(name, id)) || {};
    return this.setDoc(name, id, { ...cur, ...partial });
  },
  async _claimName(code, data) {
    const wanted = String((data && data.name) || '').replace(/[<>"`]/g, '').trim().slice(0, 80);
    if (!wanted) return true;
    if (this._srvName[code]) return true;                       /* the server already has a name — never overwrite */
    const { error } = await this._sb.rpc('student_claim_name', { p_code: code, p_name: wanted });
    if (error) { console.error('[Supabase] name save failed:', error.message); return false; }
    this._srvName[code] = wanted;
    const rec = (this._cache.students || {})[code]; if (rec) rec.name = wanted;
    return true;
  },
  /* Student picks their field/option ONCE (server checks it is one of the department's options) */
  async setStudentOption(code, option) {
    if (this._dead || !code || !option) return false;
    try {
      const { data, error } = await this._withTimeout(this._sb.rpc('student_set_option', { p_code: code, p_option: option }), 12000);
      if (error || data !== true) { console.warn('[Supabase] option save failed:', error && error.message); return false; }
      const rec = (this._cache.students || {})[code]; if (rec) rec.option = option;
      return true;
    } catch (e) { return false; }
  },
  async deleteDoc(name, id) {
    if (this._dead) return false;
    if (this._cache[name]) delete this._cache[name][id];
    delete this._sent[`${name}/${id}`]; this._kvDel('docs', `${name}/${id}`);
    if (name === 'students' && !this._isAdmin) return true;
    try {
      const { error } = await this._withTimeout(this._sb.from(name).delete().eq('id', id), 15000);
      if (error) throw error;
      this._reportSuccess(); return true;
    } catch (e) {
      console.error(`[CloudSync] deleteDoc("${name}/${id}") failed:`, e);
      this._reportError('delete', `${name}/${id}`, e, e?.message?.includes('Timed out')); return false;
    }
  },
  /* Safe "read → decide → write" with a version number (retries if two devices collide). */
  async runTransaction(name, id, updateFn) {
    if (this._dead) return { ok: false, timedOut: true };
    try {
      for (let i = 0; i < 6; i++) {
        const { data: row, error } = await this._withTimeout(this._sb.from(name).select('data,version').eq('id', id).maybeSingle(), 12000);
        if (error) return { ok: false, error, code: error.code };
        const r = updateFn(row ? row.data : undefined);
        if (!r || !r.ok) return r;
        let err = null, done = false;
        if (!row) { const x = await this._sb.from(name).insert({ id, data: r.data }); err = x.error; done = !x.error; if (err && err.code === '23505') continue; }
        else { const x = await this._sb.from(name).update({ data: r.data }).eq('id', id).eq('version', row.version).select('id'); err = x.error; done = !!(x.data && x.data.length); }
        if (err) return { ok: false, error: err, code: err.code === '42501' ? 'permission-denied' : err.code };
        if (done) { (this._cache[name] = this._cache[name] || {})[id] = r.data; delete this._sent[`${name}/${id}`]; this._reportSuccess(); return r; }
      }
      return { ok: false, timedOut: true };
    } catch (e) { return { ok: false, timedOut: true, error: e }; }
  },

  /* Device limit + "active today" — server functions, so students never see other students' data */
  async registerDevice(code, deviceId) {
    if (this._dead) return { ok: false, timedOut: true };
    try {
      const { data, error } = await this._withTimeout(this._sb.rpc('register_device', { p_code: code, p_device: deviceId }), 12000);
      if (error) return { ok: false, error, code: error.code === '42501' ? 'permission-denied' : error.code };
      return data && data.ok ? { ok: true } : { ok: false, reason: data && data.reason };
    } catch (e) { return { ok: false, timedOut: true, error: e }; }
  },
  recordLogin(code) { if (!this._dead) this._sb.rpc('record_login', { p_code: code }).then(() => {}, () => {}); },

  /* ── v2.9.7 ADMIN FUNCTIONS (server checks the caller: full admin to change, any admin to read) ── */
  async _adminRpc(fn, args) {
    if (this._dead) return { ok: false, error: { message: 'offline' } };
    try {
      const { data, error } = await this._withTimeout(this._sb.rpc(fn, args || {}), 20000);
      if (error) return { ok: false, error };
      return { ok: true, data };
    } catch (e) { return { ok: false, error: e }; }
  },
  async adminActivity()              { const r = await this._adminRpc('admin_activity');                    return r.ok && Array.isArray(r.data) ? r.data : null; },
  async adminStudentDevices(code)    { const r = await this._adminRpc('admin_student_devices', { p_code: code }); return r.ok && Array.isArray(r.data) ? r.data : null; },
  async adminResetDevices(code)      { const r = await this._adminRpc('admin_reset_devices', { p_code: code });   return !!(r.ok && r.data && r.data.ok); },
  async adminArchiveList()           { const r = await this._adminRpc('admin_archive_list');                return r.ok && Array.isArray(r.data) ? r.data : null; },
  async adminRestore(code)           { const r = await this._adminRpc('admin_restore_student', { p_code: code }); return r.ok ? (r.data || { ok: false }) : { ok: false, reason: 'error', error: r.error }; },
  async adminRetire(codes, reason, note) {
    const r = await this._adminRpc('admin_retire_students', { p_codes: codes, p_reason: reason || '', p_note: note || '' });
    if (r.ok && r.data) {
      /* the retired students are no longer in the database — drop them from this admin's copy so a later save can never bring them back */
      const skipped = new Set(r.data.skipped || []);
      codes.forEach(c => { if (!skipped.has(c)) { if (this._cache.students) delete this._cache.students[c]; delete this._sent['students/' + c]; this._failed.delete('students/' + c); this._kvDel('docs', 'students/' + c); } });
      try { this._fireExtraListeners('students', this._cache.students || {}); } catch (e) {}
    }
    return r.ok ? r.data : null;
  },
  async adminArchiveFull() {
    try {
      const { data, error } = await this._withTimeout(this._sb.from('student_archive').select('id,data,retired_at').order('retired_at', { ascending: false }).limit(5000), 30000);
      return error ? null : (data || []);
    } catch (e) { return null; }
  },
  /* Version of a course as it is in the database right now (null = no such course). Throws on a network/server error. */
  async getCourseVersion(code) {
    const { data, error } = await this._withTimeout(this._sb.from('course_content').select('version').eq('id', code).maybeSingle(), 12000);
    if (error) throw error;
    return data ? data.version : null;
  },
  /* One-step course save. expectVersion: number >=1 (it existed when opened), 0 (it did not exist), null (no check).
     Returns { ok:true, version } | { ok:false, reason:'conflict'|'error', version?, error? } */
  async saveCourse(code, content, textbook, qbank, expectVersion) {
    const r = await this._adminRpc('save_course', { p_code: code, p_content: content, p_textbook: textbook, p_qbank: qbank, p_expect_version: expectVersion === undefined ? null : expectVersion });
    if (!r.ok) { this._reportError('save', 'course_content/' + code, r.error, false); return { ok: false, reason: 'error', error: r.error }; }
    if (r.data && r.data.ok) {
      const put = (n, d) => { (this._cache[n] = this._cache[n] || {})[code] = d; delete this._sent[`${n}/${code}`]; if (this._DOC_TABLES.includes(n)) this._kvPut('docs', `${n}/${code}`, { at: Date.now(), data: d }); };
      put('course_content', content); put('course_textbook', textbook); put('course_qbank', qbank);
      this._reportSuccess();
      return { ok: true, version: r.data.version };
    }
    return { ok: false, reason: (r.data && r.data.reason) || 'error', version: r.data && r.data.version };
  },
  async deleteCourse(code) {
    const r = await this._adminRpc('delete_course', { p_code: code });
    if (r.ok && r.data && r.data.ok) { this._DOC_TABLES.forEach(n => { if (this._cache[n]) delete this._cache[n][code]; delete this._sent[`${n}/${code}`]; this._kvDel('docs', `${n}/${code}`); }); return true; }
    return false;
  },

  /* ── FILES ── Supabase Storage bucket "uploads" */
  async uploadFile(folder, file) {
    if (this._dead) return null;
    const bucket = (window.SupabaseConfig || {}).bucket || 'uploads';
    try {
      const ext = (file.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await this._withTimeout(this._sb.storage.from(bucket).upload(path, file, { contentType: file.type || undefined, upsert: false }), 60000);
      if (error) throw error;
      this._reportSuccess();
      return this._sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    } catch (e) {
      console.error(`[CloudSync] uploadFile("${folder}") failed:`, e);
      this._reportError('upload', folder, e, String(e?.message || e).includes('Timed out')); return null;
    }
  },
};
