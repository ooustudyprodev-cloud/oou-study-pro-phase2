'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   OOU STUDY PRO — admin.js v2.9.8
   Standalone admin portal. Shares IDB + localStorage with student portal.
   Warm light theme. Tab-based. Responsive sidebar.
═══════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════
   SHARED CONSTANTS — must match app.js exactly
═══════════════════════════════════════════════════ */
/* Live network speed — same Network Information API approach as the
   student app; Chrome/Android only, stays blank (not a fake number)
   on Safari/Firefox where it isn't supported. Lets you tell "the
   connection is just slow right now" apart from a real bug while
   working the dashboard on mobile data. */
const NetSpeed = {
  _elId: null,
  _conn: (navigator.connection || navigator.mozConnection || navigator.webkitConnection || null),
  _onChange: null,
  watch(elId) {
    this._elId = elId;
    if (!this._conn) { const el=document.getElementById(elId); if(el) el.textContent=''; return; }
    this._render();
    if (this._onChange) this._conn.removeEventListener('change', this._onChange);
    this._onChange = () => this._render();
    this._conn.addEventListener('change', this._onChange);
  },
  _render() {
    const el = document.getElementById(this._elId); if (!el || !this._conn) return;
    const c = this._conn;
    const mbps = typeof c.downlink === 'number' ? c.downlink : null;
    const type = (c.effectiveType || '').toUpperCase();
    if (mbps===null && !type) { el.textContent=''; return; }
    const quality = mbps!==null ? (mbps>=5?'🟢':mbps>=1.5?'🟡':'🔴') : '';
    el.textContent = `${quality} ${type}${mbps!==null?` · ~${mbps} Mbps`:''}`.trim();
  },
};

/* v2.9.3: no lazy loading — features/admin-editor.js and vendor/cm6-json.min.js are normal <script> tags in admin.html. */

/* v2.9.5: the admin AI content generator was removed completely (no Gemini keys or AI calls on the admin side). */
/* Semester helpers (same rules as the student app): 1 / "1" / "First" / "1st" → First … */
function _normSem(v) { const t = String(v == null ? '' : v).toLowerCase().trim(); if (!t) return ''; if (/^(1|1st|first|harmattan)/.test(t)) return 'First'; if (/^(2|2nd|second|rain)/.test(t)) return 'Second'; return ''; }
/* "ECO 101", "eco101" and "ECO101" are ONE course */
/* first emoji / character the admin typed (handles multi-part emojis like 👨‍🏫 or 🏳️‍🌈) */
function _firstGlyph(v) {
  v = String(v || '').trim(); if (!v) return '';
  try { if (window.Intl && Intl.Segmenter) { const it = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(v)[Symbol.iterator]().next(); return it.value.segment; } } catch (e) {}
  return Array.from(v)[0];
}
function _normCourseCode(c) { return String(c || '').replace(/\s+/g, '').toUpperCase(); }
function _semNum(n) { return n === 'Second' ? 2 : 1; }
function _courseSemester(code) {
  const c = LS.getExtraCourses().find(x => x.code === code) || COURSES_BASE.find(x => x.code === code);
  return _normSem(c && c.semester) || '';
}

/* ── Course helpers (core, always loaded — moved here from features/admin-editor.js in v2.9.3) ── */
const COURSES_BASE = []; /* clean slate — every course is created fresh via the Courses tab, nothing pre-seeded */

function _codeLevel(code) {
  /* The level is the first digit of the 3-digit number at the END of the code, so all of these work:
     GST111 · ECO 201 · OOU-ECO 261 · OOU-ASS 371 · EDU 400 */
  const m = String(code || '').match(/(\d)\d{2}\D*$/);
  if (!m) return '100L';
  const d = parseInt(m[1], 10);
  return (d >= 1 && d <= 5) ? d + '00L' : '100L';
}

function getLiveCourses() {
  const extra = LS.getExtraCourses();
  const base  = [...COURSES_BASE];
  extra.forEach(e => {
    const i = base.findIndex(c => c.code === e.code);
    if (i >= 0) base[i] = { ...base[i], ...e };
    else base.push(e);
  });
  return base.filter(c => c && c.code);   /* never let a code-less row reach the sorts */
}

const A = {
  version: '2.12.2',
  waGroup:    'https://chat.whatsapp.com/DEt7nFVhLodCBzK5mYOh5N',
  bugWA:      '2347054543599',
  IDB_NAME:   'oou_study_pro_v5',
  IDB_STORE:  'courses',
  LS: {
    SESSION:    'oou_admin_session_v5',
    USERS:      'oou_users_v5',
    SETTINGS:   'oou_admin_data_v5',
    BLACKLIST:  'oou_blacklist_v5',
    DEVICES:    'oou_devices_v5',
    BADGES:     'oou_badges_v5',
    EXTRA_CRS:  'oou_admin_extra_courses_v5',
    TODAY:      'oou_today_logins_v5',
    COURSE_OV:  'oou_course_overrides_v5',
  },
  BADGE_OPTS: ['🏆 Course Contributor','📚 Content Pioneer','⭐ Verified Helper','🔥 Active Scholar','🎖️ Top Student'],
};

/* ═══════════════════════════════════════════════════
   COURSE JSON KEY ORDER  (v2.9.2)  — "json key order 🏷️"
   WHY THIS EXISTS: course content is stored in Postgres `jsonb` columns, and jsonb does NOT remember the
   order keys were written in — it hands them back sorted by length (so "metadata" sank below "notes", and
   code / dept / level / title / weeks / semester / description came back jumbled). The data was never wrong,
   only its order on screen. So the editor puts the keys back in a fixed, readable order every time a course
   is opened and every time ⚙ Format JSON is pressed. Only the ORDER changes — never a value.
   To change an order, edit the lists below (keys not listed keep their place after the listed ones).
═══════════════════════════════════════════════════ */
const CourseJsonOrder = {
  TOP:      ['metadata', 'code', 'notes', 'textbook', 'qbank'],
  METADATA: ['code', 'title', 'level', 'semester', 'dept', 'weeks', 'description'],
  NOTE:     ['week', 'title', 'content'],
  EXAMPLE:  ['t', 'b'],
  CHAPTER:  ['ch', 'body'],
  QUESTION: ['q', 'opts', 'ans', 'why', 'week', 'difficulty'],
  _isObj(o) { return o && typeof o === 'object' && !Array.isArray(o); },
  _order(o, keys) {
    if (!this._isObj(o)) return o;
    const out = {};
    keys.forEach(k => { if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = o[k]; });
    Object.keys(o).forEach(k => { if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = o[k]; });
    return out;
  },
  apply(d) {
    if (!this._isObj(d)) return d;
    const o = this._order(d, this.TOP);
    if (this._isObj(o.metadata)) o.metadata = this._order(o.metadata, this.METADATA);
    if (Array.isArray(o.notes)) o.notes = o.notes.map(n => {
      const w = this._order(n, this.NOTE);
      if (this._isObj(w) && Array.isArray(w.content)) w.content = w.content.map(b => (this._isObj(b) && this._isObj(b.example)) ? { ...b, example: this._order(b.example, this.EXAMPLE) } : b);
      return w;
    });
    if (Array.isArray(o.textbook)) o.textbook = o.textbook.map(c => this._order(c, this.CHAPTER));
    if (Array.isArray(o.qbank)) o.qbank = o.qbank.map(q => this._order(q, this.QUESTION));
    return o;
  },
  /* text in → text out (re-indented, keys in order). Text that is not valid JSON yet is returned untouched. */
  text(txt) { try { return JSON.stringify(this.apply(JSON.parse(txt)), null, 2); } catch (e) { return txt; } },
};

/* ═══════════════════════════════════════════════════
   COURSE CONTENT STORE — now backed by CloudSync ('course_content'
   collection, one doc per course code) instead of raw per-device
   IndexedDB. Same method names/signatures as before so nothing else
   in this file needed to change.

   NOTE: the database caps a single document at ~1MB. A course's notes +
   textbook + qbank combined should stay well under that for normal
   use, but a course with an unusually huge qbank could theoretically
   hit it — if a save ever fails with a "document too large" style
   error in the console, that's what happened; split that course's
   content or trim the qbank.
═══════════════════════════════════════════════════ */

const AdminIDB = {
  /* One course at a time (fast, never times out on big content); the list of which courses have content is a cheap ID-only read. */
  async open() { return true; },
  /* v2.9.7: the version of each course as it was when this admin opened it. Saving sends it back; if somebody else saved the
     course in the meantime the server refuses (nothing is overwritten). */
  _ver: {}, lastConflict: false,
  async get(code) {
    delete (CloudSync._cache.course_content || {})[code]; delete (CloudSync._cache.course_textbook || {})[code]; delete (CloudSync._cache.course_qbank || {})[code];
    const [base, tb, qb, ver] = await Promise.all([
      CloudSync.getDocAsync('course_content', code),
      CloudSync.getDocAsync('course_textbook', code),
      CloudSync.getDocAsync('course_qbank', code),
      CloudSync.getCourseVersion(code).catch(() => undefined),
    ]);
    if (ver === undefined) delete this._ver[code]; else this._ver[code] = ver === null ? 0 : ver;   /* 0 = the course did not exist */
    if (!base) return null;
    return { ...base, textbook: (tb && tb.textbook) || [], qbank: (qb && qb.qbank) || [] };
  },
  /* v2.9.3: the "which courses have content" list is a heavy server query — cache it (60 s), share one in-flight request, and drop it whenever content changes. */
  _keys: null, _keysAt: 0, _keysP: null,
  _dropKeys() { this._keys = null; this._keysAt = 0; },
  /* The three course tables are written by ONE server function (all or nothing). Returns true/false; after false, lastConflict tells why. */
  async set(code, data) {
    this._dropKeys(); this.lastConflict = false;
    const { textbook, qbank, ...rest } = data;
    const expect = this._ver[code] === undefined ? null : this._ver[code];
    const r = await CloudSync.saveCourse(code, { code, ...rest }, { code, textbook: textbook || [] }, { code, qbank: qbank || [] }, expect);
    if (r.ok) { this._ver[code] = r.version; return true; }
    if (r.reason === 'conflict') this.lastConflict = true;
    return false;
  },
  async del(code) {
    this._dropKeys();
    const ok = await CloudSync.deleteCourse(code);
    if (ok) delete this._ver[code];
    return ok;
  },
  async allKeys() { return CloudSync.listIds('course_content'); },
  /* Only courses that really have an outline — empty rows (e.g. bulk-created by SQL) don't count as "live content". */
  async contentKeys(force) {
    if (!force && this._keys && Date.now() - this._keysAt < 60000) return this._keys;
    if (this._keysP) return this._keysP;
    this._keysP = CloudSync.listContentIds().then(k => { this._keys = k; this._keysAt = Date.now(); return k; }).finally(() => { this._keysP = null; });
    return this._keysP;
  },
  async clearAll() {
    this._dropKeys();
    const keys = await this.allKeys();
    for (let i = 0; i < keys.length; i += 10) await Promise.all(keys.slice(i, i + 10).map(k => CloudSync.deleteCourse(k)));
    this._ver = {};
    return true;
  },
};

/* ═══════════════════════════════════════════════════
   LS STORE — now backed by CloudSync (Supabase when a real
   supabase-config.js is in place, localStorage fallback otherwise).
   Every method below keeps its old name/signature so the rest of
   this file didn't need to change — only what's UNDER the hood did.
═══════════════════════════════════════════════════ */
const LS = {
  /* Still-local, per-device things that genuinely don't need to sync
     (theme preference, this device's own scratch state). */
  get(k)    { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k)    { try { localStorage.removeItem(k); } catch {} },

  /* ── Students (was a single array under one key — now one Supabase
     doc per student, keyed by code, diffed on every setUsers() call
     so every existing "get array, mutate, setUsers(wholeArray)" call
     site throughout this file keeps working unchanged). ── */
  getUsers() {
    const all = CloudSync.getAll('students');
    /* The row id IS the code. Self-serve records used to be saved without a "code" field, which made a later
       setUsers() think they were gone and delete them — so always take the code from the row id. */
    const arr = Object.entries(all).map(([id, u]) => ({ ...u, code: id }));
    return arr;
  },
  setUsers(arr) {
    const prev = CloudSync.getAll('students');
    const valid = arr.filter(u => u && u.code);
    const nextCodes = new Set(valid.map(u => u.code));
    const ops = [];
    Object.keys(prev).forEach(code => { if (!nextCodes.has(code)) ops.push(CloudSync.deleteDoc('students', code)); });
    valid.forEach(u => ops.push(CloudSync.setDoc('students', u.code, u)));
    return Promise.all(ops); /* callers that need to confirm success can await this; others can ignore it exactly as before */
  },

  /* ── Settings (semester/session/examDate/badges) — one small shared doc ── */
  getSettings()  { return CloudSync.getDoc('meta', 'settings') || { semester:'First Semester', examDate:'', badges:{} }; },
  setSettings(s) { CloudSync.setDoc('meta', 'settings', s); },

  /* ── Blacklist (suspended codes) — one small shared doc ── */
  getBlacklist()     { return (CloudSync.getDoc('meta', 'blacklist') || {}).codes || []; },
  setBlacklist(b)    { return CloudSync.setDoc('meta', 'blacklist', { codes: b }); },
  getAccess()        { return CloudSync.getDoc('meta', 'access_control') || { studentLoginLocked: false, message: '' }; },
  setAccess(a)       { return CloudSync.setDoc('meta', 'access_control', a); },
  blacklist(code)    { const b=this.getBlacklist(); if(!b.includes(code)){b.push(code);return this.setBlacklist(b);} return Promise.resolve(true); },
  unblacklist(code)  { return this.setBlacklist(this.getBlacklist().filter(c=>c!==code)); },
  isBlacklisted(c)   { return this.getBlacklist().includes(c); },

  /* ── Device seats + "active today" (v2.9.7) ── seats live in the server's owners table; one cheap call returns, for every code,
     how many devices it uses and when it was last seen. Refreshed when the dashboard opens, when Students/Overview open, and every 3 minutes. */
  _act: {}, _actAt: 0,
  async loadActivity(force) {
    if (!force && Date.now() - this._actAt < 20000) return false;
    const rows = await CloudSync.adminActivity();
    if (!rows) return false;
    const m = {}; rows.forEach(r => { m[r.code] = { devices: r.devices || 0, last: r.last_seen || null }; });
    this._act = m; this._actAt = Date.now();
    return true;
  },
  deviceCount(code)  { return (this._act[code] || {}).devices || 0; },
  /* Frees every seat of this code (server function; full admins only). Returns true only when the server confirmed it. */
  async resetDevices(code) {
    const ok = await CloudSync.adminResetDevices(code);
    if (ok) this._act[code] = { ...(this._act[code] || {}), devices: 0 };
    return ok;
  },

  /* ── Badges (v2.9.7): stored inside each student's own record (they used to sit in settings, readable by every student) ── */
  getBadges(uid)     { const u = CloudSync.getAll('students')[uid]; if (u && Array.isArray(u.badges)) return u.badges; return (this.getSettings().badges||{})[uid]||[]; },
  _setBadgeList(uid, list) { const u = CloudSync.getAll('students')[uid]; if (!u) return Promise.resolve(false); return CloudSync.setDoc('students', uid, { ...u, badges: list }); },
  setBadge(uid,b)    { const l = this.getBadges(uid).slice(); if (!l.includes(b)) l.push(b); return this._setBadgeList(uid, l); },
  removeBadge(uid,b) { return this._setBadgeList(uid, this.getBadges(uid).filter(x => x !== b)); },

  /* ── Admin-added extra courses — one Supabase doc per course code ── */
  /* Every record is guaranteed a .code: if a record was stored without one (older/manual rows), the document id IS the code. */
  getExtraCourses()  {
    return Object.entries(CloudSync.getAll('admin_extra_courses'))
      .filter(([, v]) => v && typeof v === 'object')
      .map(([id, v]) => (v.code ? v : { ...v, code: String(id) }));
  },
  setExtraCourses(c) {
    const prev = CloudSync.getAll('admin_extra_courses');
    const nextCodes = new Set(c.map(x => x.code));
    const ops = [];
    Object.keys(prev).forEach(code => { if (!nextCodes.has(code)) ops.push(CloudSync.deleteDoc('admin_extra_courses', code)); });
    c.forEach(x => ops.push(CloudSync.setDoc('admin_extra_courses', x.code, x)));
    return Promise.all(ops);
  },

  /* ── Per-student course overrides — one doc per student code ── */
  getCourseOverrides(code)    { return CloudSync.getDoc('course_overrides', code) || {add:[],remove:[]}; },
  setCourseOverrides(code,ov) { CloudSync.setDoc('course_overrides', code, ov); },

  /* Audit trail — "tied to admin, admin" per request: every meaningful
     change is stamped with which admin ID made it, not just "some
     browser did this". Capped at the last 200 entries. Shared doc so
     you see the same log regardless of which device you're on. */
  /* Was a silent data-loss bug: this read-then-write pattern reads
     whatever's in the local cache before writing back — but on a
     fresh login, this could fire before the very first Supabase sync
     for 'meta' had finished loading, meaning "cur" was still empty and
     every login would silently WIPE the entire activity history down
     to just that one "Logged in" entry. Waiting for the initial sync
     first means logActivity always reads real history before it ever
     writes. */
  ACTIVITY_RETENTION_DAYS: 14,
  async logActivity(user, action) {
    if (typeof AdminApp !== 'undefined' && AdminApp._dataReady) await AdminApp._dataReady;
    const cutoff = Date.now() - this.ACTIVITY_RETENTION_DAYS*24*60*60*1000;
    const cur = (CloudSync.getDoc('meta', 'activity_log') || {}).entries || [];
    cur.unshift({ ts: Date.now(), user: user || 'unknown', action });
    /* Time-based retention (14 days) is the real limit here — what an
       admin actually did and when, kept for a real window of history.
       The 200-count cap stays only as a hard safety ceiling in case of
       an unusually high-activity stretch inside that window; it should
       rarely if ever be the thing that trims entries in practice. */
    const kept = cur.filter(e => (e.ts||0) >= cutoff).slice(0, 200);
    await CloudSync.setDoc('meta', 'activity_log', { entries: kept });
  },
  getActivity() {
    const cutoff = Date.now() - this.ACTIVITY_RETENTION_DAYS*24*60*60*1000;
    return ((CloudSync.getDoc('meta', 'activity_log') || {}).entries || []).filter(e => (e.ts||0) >= cutoff);
  },

  /* "active today" = codes whose last-seen date (UTC) is today; same {code: 'YYYY-MM-DD'} shape the Overview always used */
  getTodayLogins()   { const o = {}; Object.keys(this._act).forEach(c => { const t = this._act[c].last; if (t) o[c] = String(t).slice(0, 10); }); return o; },

  /* ── Departments / Faculties — used directly via CloudSync.getDoc /
     getAll elsewhere in this file with the literal collection names
     'departments' / 'faculties' (previously literal localStorage keys
     'oou_admin_depts_v5' / 'oou_admin_faculties_v5'). See the
     _cloudGet/_cloudSet shims below used at those call sites. ── */
};

/* Departments/Faculties/Submissions were previously read via
   LS.get('oou_admin_depts_v5') etc. as a single blob. Converting every
   call site to CloudSync.getAll/setDoc directly (rather than adding
   more special cases to LS above) — these two small helpers translate
   between the old "one object with many keys" shape and CloudSync's
   "one doc per key" collections, so the rest of the file's calls to
   LS.get('oou_admin_depts_v5') / LS.set('oou_admin_depts_v5', obj)
   keep working unchanged. */
(function shimLegacyBlobKeys(){
  const BLOB_TO_COLLECTION = {
    'oou_admin_depts_v5':     'departments',
    'oou_admin_faculties_v5': 'faculties',
  };
  const _origGet = LS.get.bind(LS);
  const _origSet = LS.set.bind(LS);
  LS.get = function(k){
    /* a COPY — callers edit it and hand it back to LS.set, which then compares it with the live data
       (editing the live data directly is what made new/renamed/deleted faculties not save) */
    if (BLOB_TO_COLLECTION[k]) { const live = CloudSync.getAll(BLOB_TO_COLLECTION[k]), out = {}; Object.keys(live).forEach(id => { const v = live[id]; out[id] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v; }); return out; }
    return _origGet(k);
  };
  LS.set = function(k, v){
    if (BLOB_TO_COLLECTION[k]) {
      const coll = BLOB_TO_COLLECTION[k];
      const prev = CloudSync.getAll(coll);
      const nextKeys = new Set(Object.keys(v||{}));
      Object.keys(prev).forEach(id => { if (!nextKeys.has(id)) CloudSync.deleteDoc(coll, id); });
      Object.entries(v||{}).forEach(([id, val]) => { if (JSON.stringify(prev[id]) !== JSON.stringify(val)) CloudSync.setDoc(coll, id, val); });
      return;
    }
    _origSet(k, v);
  };
  /* Submissions: was a plain array under 'oou_submissions_v1' — now the
     'submissions' collection, one doc per submission id. */
  const _get2 = LS.get.bind(LS);
  const _set2 = LS.set.bind(LS);
  LS.get = function(k){
    if (k === 'oou_submissions_v1') return Object.values(CloudSync.getAll('submissions'));
    return _get2(k);
  };
  LS.set = function(k, arr){
    if (k === 'oou_submissions_v1') {
      const prev = CloudSync.getAll('submissions');
      const nextIds = new Set((arr||[]).map(s => s.id));
      Object.keys(prev).forEach(id => { if (!nextIds.has(id)) CloudSync.deleteDoc('submissions', id); });
      (arr||[]).forEach(s => CloudSync.setDoc('submissions', s.id, s));
      return;
    }
    _set2(k, arr);
  };
})();

/* ═══════════════════════════════════════════════════
   DEPARTMENT / FACULTY REFERENCE DATA
   Shared by the Departments tab and the Faculty tab so
   both always agree on names. Admin-created departments
   (oou_admin_depts_v5) always take priority over these
   fallbacks — they only fill gaps for legacy/seed codes.
═══════════════════════════════════════════════════ */
const DEPT_NAMES = {}; /* clean slate — department names come entirely from what's created live in the Departments/Faculty tabs */

/* Mirrors Config.deptCourses in app.js — each department's default course
   list. Used by the student panel to tell "default" courses apart from
   ones an admin has manually added/removed for a single student. */

/* Legacy fallback faculty for codes that predate the Faculty system.
   Used only when a department has no admin-assigned `faculty` yet. */
const LEGACY_DEPT_FACULTY = {}; /* clean slate — every department's faculty comes from the live Departments/Faculty data, no hardcoded fallback needed */

/* Full initial OOU faculty structure, seeded once into localStorage the
   first time the Faculty tab is opened. Format per entry: "CODE:Name". */
const OOU_FACULTY_SEED = {}; /* clean slate — no auto-seeded faculty structure; every faculty/department is created fresh via the Faculty tab */

/* ═══════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════ */
function toast(msg, dur = 3000) {
  const el = document.getElementById('a-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), dur);
}

/* ═══════════════════════════════════════════════════
   COLOR — courses used to be limited to a fixed 12-swatch palette
   (too small once you're managing dozens of courses). Replaced with a
   true color picker (native <input type="color"> — the same HSV-area +
   hue-slider + hex-input UI as any OS color picker) plus a random-hex
   generator for new courses, so there's no ceiling on how many
   distinct colors the catalogue can have.
═══════════════════════════════════════════════════════════════ */
function _hexToRgba(hex, alpha) {
  try {
    const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    return `rgba(${r},${g},${b},${alpha})`;
  } catch { return `rgba(59,110,212,${alpha})`; }
}
function randomAccentColor() {
  /* Random hue, fixed saturation/lightness band — keeps every random
     color readable as a card accent, instead of risking a hue that's
     too dark, too pale, or too saturated to read comfortably. */
  const h = Math.floor(Math.random() * 360);
  const s = 55 + Math.floor(Math.random() * 20); // 55–75%
  const l = 45 + Math.floor(Math.random() * 12); // 45–57%
  const k = n => (n + h / 30) % 12;
  const sN = s / 100, lN = l / 100;
  const a = sN * Math.min(lN, 1 - lN);
  const f = n => lN - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = x => Math.round(255 * x).toString(16).padStart(2, '0');
  const hex = `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
  return { hex, bg: _hexToRgba(hex, 0.12) };
}

/* ═══════════════════════════════════════════════════
   ADMIN THEME — Light / Dark only (per admin preference,
   the 3-mode reading system is a student-portal-only thing)
═══════════════════════════════════════════════════ */
const AdminTheme = {
  KEY: 'oou_admin_theme_v1',
  apply(mode) {
    document.body.classList.toggle('a-dark', mode === 'dark');
    localStorage.setItem(this.KEY, mode);
    const btn = document.getElementById('a-theme-toggle');
    if (btn) btn.innerHTML = mode === 'dark' ? '☀️<span class="a-lbl"> Light</span>' : '🌙<span class="a-lbl"> Dark</span>';
  },
  toggle() { this.apply(document.body.classList.contains('a-dark') ? 'light' : 'dark'); },
  /* v2.14.0: A1 Command Center is the only admin look — always dark, no toggle. */
  init() { this.apply('dark'); document.body.classList.add('a-cmd'); },
};

/* ═══════════════════════════════════════════════════
   ADMIN APP
═══════════════════════════════════════════════════ */
const AdminApp = {
  _role:       null,
  _activeTab:  'overview',
  _students:   [],
  _filteredSt: [],
  _editingSubId: null,
  _editingIdx: -1,

  /* ── AUTH ── Admins sign in on the normal login page (index.html) with e-mail + password,
     checked by Supabase. There is no admin ID / passphrase in this file any more. */

  logout(reason) {
    if (!reason && !confirm('Log out?')) return;
    try { localStorage.removeItem(A.LS.SESSION); } catch {}
    CloudSync.signOut();
    this._role = null; this._adminUser = null;
    this._stopActivityWatch();
    if (reason) {
      /* Auto-logout (inactivity) — reload straight to the login
         screen with an explanation instead of a silent, unexplained
         kick, so it doesn't look like the app just broke. */
      try { sessionStorage.setItem('oou_admin_logout_reason', reason); } catch {}
    }
    location.replace('index.html');
  },

  /* ── 10-MINUTE INACTIVITY SESSION ──
     Replaces the old 30-day silent restore, which was the actual root
     cause of every "doesn't reach the cloud" bug: it kept the
     dashboard UI logged in for a month without ever calling
     CloudSync.signInAdmin() again, so Supabase's real auth session
     could silently be stale, anonymous, or gone entirely while the
     app itself looked perfectly logged in. A short, enforced,
     reload-proof inactivity window means a real re-authentication
     (a real signInAdmin() call) happens far more often, so this
     can't quietly drift out of sync again.
     - lastActivity is written to localStorage (survives reloads) and
       refreshed on real user interaction, throttled to at most once
       every 15s so it isn't hammering localStorage on every pixel of
       mouse movement.
     - A live in-tab timer also force-logs-out after 10 minutes even
       if the tab is left open with no reload at all. */
  _lastActivityWrite: 0,
  _activityTimer: null,
  _touchActivity() {
    try {
      const s = JSON.parse(localStorage.getItem(A.LS.SESSION) || '{}');
      if (!s.role) return;
      const now = Date.now();
      if (now - this._lastActivityWrite < 15000) return; // throttle
      this._lastActivityWrite = now;
      s.lastActivity = now;
      localStorage.setItem(A.LS.SESSION, JSON.stringify(s));
    } catch {}
    this._resetActivityTimer();
  },
  _resetActivityTimer() {
    if (this._activityTimer) clearTimeout(this._activityTimer);
    if (!this._role) return;
    this._activityTimer = setTimeout(() => {
      if (this._role) this.logout('inactive');
    }, 10 * 60 * 1000);
  },
  _stopActivityWatch() {
    if (this._activityTimer) clearTimeout(this._activityTimer);
    this._activityTimer = null;
  },
  _startActivityWatch() {
    if (this._activityBound) { this._resetActivityTimer(); return; }
    this._activityBound = true;
    ['click','keydown','mousemove','touchstart','scroll'].forEach(evt =>
      document.addEventListener(evt, () => this._touchActivity(), { passive: true }));
    this._resetActivityTimer();
  },

  async _showApp() {
    if (this._dataReady) await this._dataReady;
    document.getElementById('a-cloud-loading')?.remove();
    const app = document.getElementById('a-app');
    app.style.display = 'flex';
    app.style.flexDirection = 'column';
    this._startActivityWatch();
    NetSpeed.watch('a-netspeed');
    const chip = document.getElementById('a-role-chip');
    const sideRole = document.getElementById('a-sidebar-role');
    const label = this._role==='full'?'🔑 Full Access':'👥 Student Manager';
    if (chip) chip.textContent = label;
    if (sideRole) sideRole.textContent = label;
    this._initClock();
    this._loadStudents();
    /* Hide restricted tabs for students-only role */
    if (this._isStudentsOnly()) {
      ['courses','editor','departments','faculty','archive','lookups'].forEach(t => {
        document.querySelectorAll(`[data-tab="${t}"]`).forEach(el => el.style.display = 'none');
      });
    }
    this.goTab('overview');
    this.loadSettings();
    /* Submissions / Lookups render only when their tab is opened (see goTab); their sidebar badges
       update as soon as the background load finishes. */
  },


  /* ── CLOCK ── */
  _initClock() {
    const el = document.getElementById('a-clock');
    const tick = () => { if (el) el.textContent = new Date().toLocaleTimeString('en-NG',{hour:'2-digit',minute:'2-digit',second:'2-digit'}); };
    tick(); setInterval(() => { if (!document.hidden) tick(); }, 1000);   /* v2.9.5: no clock redraw while the tab is in the background */
  },

  /* ── SIDEBAR / NAVIGATION ── */
  _isStudentsOnly() { return this._role === 'students'; },
  /* v2.9.7: devices used + last seen for every code (one call). Redraws Overview / Students when new numbers arrive. */
  async _refreshActivity(force) {
    const ok = await LS.loadActivity(force);
    if (!ok) return;
    if (this._activeTab === 'overview') { try { this.renderOverview(); } catch (e) {} }
    else if (this._activeTab === 'students') { try { this._renderStudentTable(); } catch (e) {} }
  },

  goTab(id) {
    if (this._isStudentsOnly() && ['courses','editor','departments','faculty','archive','lookups'].includes(id)) {
      toast('⚠ Your access level does not include course management.'); return;
    }
    this._activeTab = id;
    document.querySelectorAll('.a-tab').forEach(t => t.classList.remove('active'));
    document.getElementById(`tab-${id}`)?.classList.add('active');
    document.querySelectorAll('.a-nav-item').forEach(n => n.classList.toggle('active', n.dataset.tab === id));
    this._closeSidebar();
    /* render */
    switch(id) {
      case 'departments':   this.renderDepartments(); break;
      case 'overview':      this.renderOverview(); this._refreshActivity(); if (typeof CommandCenter !== 'undefined') CommandCenter.render(); break;
      case 'faculty':   this.renderFaculty(); break;
      case 'students':      this.renderStudents(); this._refreshActivity(); break;
      case 'lifecycle':     this.renderLifecycle(); break;
      case 'courses':       this.renderCourses(); break;
      case 'editor':        this._ed().then(ok => { if (ok) VscEditor.init(); }); break;
      case 'settings':      if (typeof SelfServeAdmin !== 'undefined') SelfServeAdmin.render(); this.loadSettings(); break;
      case 'archive':       this.renderArchive(); break;
      case 'lookups':       this.renderLookups(); break;
      case 'submissions':   this.renderSubmissions(); break;
      case 'devices':       if (typeof DeviceRequestsAdmin !== 'undefined') DeviceRequestsAdmin.render(); break;
      case 'chats':         if (typeof ChatAdmin !== 'undefined') ChatAdmin.render(); break;
      case 'readiness':     if (typeof ReadinessAdmin !== 'undefined') ReadinessAdmin.render(); break;
    }
  },


  toggleSidebar() {
    const sb = document.getElementById('a-sidebar');
    const ov = document.getElementById('a-sidebar-overlay');
    sb?.classList.toggle('mobile-open');
    if (sb?.classList.contains('mobile-open')) { ov.style.opacity='1'; ov.style.pointerEvents='all'; }
    else { ov.style.opacity='0'; ov.style.pointerEvents='none'; }
  },

  _closeSidebar() {
    const sb = document.getElementById('a-sidebar');
    const ov = document.getElementById('a-sidebar-overlay');
    sb?.classList.remove('mobile-open');
    if (ov) { ov.style.opacity='0'; ov.style.pointerEvents='none'; }
  },

  /* Badge counts update independently of which tab is open — previously
     these only refreshed inside the full render of their own tab (or
     Overview), so a new submission/lookup arriving while viewing a
     DIFFERENT tab never updated the sidebar badge until you happened
     to switch there yourself. */
  updateSubmissionBadge() {
    const pendingSubs = (LS.get('oou_submissions_v1') || []).filter(s => s.status !== 'done').length;
    _set('nav-submission-count', pendingSubs);
    const subBadge = document.getElementById('nav-submission-count');
    if (subBadge) subBadge.style.display = pendingSubs ? 'inline-block' : 'none';
    _set('stat-today', pendingSubs);
  },
  updateLookupBadge() {
    const missingCount = Object.values(CloudSync.getAll('course_lookups')).filter(l => !l.found).length;
    _set('nav-lookup-count', missingCount);
    const badge = document.getElementById('nav-lookup-count');
    if (badge) badge.style.display = missingCount ? 'inline-block' : 'none';
  },

  /* ── OVERVIEW ── */
  renderOverview() {
    const users     = LS.getUsers();
    const blacklist = LS.getBlacklist();
    const todayLog  = LS.getTodayLogins();
    const today     = new Date().toISOString().slice(0,10);

    _set('stat-students', users.length);
    _set('stat-suspended', blacklist.length);
    _set('stat-expired', users.filter(u => u.expiry && new Date(u.expiry) < new Date()).length);
    const lockBanner = document.getElementById('ov-lock-banner');
    if (lockBanner) lockBanner.style.display = LS.getAccess().studentLoginLocked ? 'block' : 'none';
    _set('nav-student-count', users.length);
    this.updateSubmissionBadge();
    this.updateLookupBadge();

    /* Count courses with IDB content — async */
    AdminIDB.contentKeys().then(keys => {
      _set('stat-courses', keys.length);
    });

    /* Exam countdown */
    const settings = LS.getSettings();
    const cdEl = document.getElementById('overview-countdown');
    const examInp = document.getElementById('ov-exam-date');
    if (examInp && settings.examDate) examInp.value = settings.examDate;
    if (cdEl) {
      if (settings.examDate) {
        const diff = Math.ceil((new Date(settings.examDate) - new Date()) / 86400000);
        cdEl.innerHTML = diff <= 0
          ? `<span style="color:var(--a-red);font-weight:700">Exam day is today or has passed!</span>`
          : `<span style="font-size:1.75rem;font-weight:800;color:var(--a-navy);font-family:'Sora',sans-serif">${diff}</span><span style="color:var(--a-text-2);margin-left:8px">days until ${settings.semester} ${AcademicYear.current(settings.sessionEndMD)} Exam</span>`;
      } else {
        cdEl.innerHTML = `<span style="color:var(--a-text-3)">No exam date set. Use the field below.</span>`;
      }
    }

    /* Date */
    const dateEl = document.getElementById('overview-date');
    if (dateEl) dateEl.textContent = new Date().toLocaleDateString('en-NG',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

    /* Activity */
    const actEl = document.getElementById('overview-activity');
    if (actEl) {
      const logEntries = Object.entries(todayLog).filter(([,d]) => d === today);
      if (!logEntries.length) {
        actEl.innerHTML = `<div style="color:var(--a-text-3);font-size:0.8125rem">No logins recorded today.</div>`;
      } else {
        actEl.innerHTML = logEntries.slice(0, 8).map(([code]) => {
          const u = users.find(x => x.code === code);
          return `<div class="a-activity-item">
            <div class="a-activity-dot" style="background:var(--a-green)"></div>
            <div class="a-activity-text">${_esc(u ? u.name : code)} <span style="color:var(--a-text-3)">(${_esc(u ? u.dept : '?')})</span></div>
            <div class="a-activity-time">Today</div>
          </div>`;
        }).join('');
      }
    }
  },

  quickSetExam() {
    const date = document.getElementById('ov-exam-date')?.value;
    if (!date) { toast('⚠ Pick a date first.'); return; }
    const s = LS.getSettings(); s.examDate = date; LS.setSettings(s);
    this.renderOverview();
    toast('✓ Exam date saved. Students see countdown immediately.');
  },

  /* ── STUDENTS ── */
  _loadStudents() { this._students = LS.getUsers(); this._filteredSt = [...this._students]; },

  _stFilter: 'all',
  renderStudents() {
    this._loadStudents();
    this._applyStudentFilters();
  },
  /* Jump to the Students tab with a status filter: all | active | suspended | expired */
  goStudents(f) {
    this._stFilter = f || 'all';
    if (this._activeTab !== 'students') this.goTab('students'); else this.renderStudents();
  },
  _applyStudentFilters() {
    const q = (document.getElementById('student-search')?.value || '').toLowerCase().trim();
    const now = new Date(), f = this._stFilter || 'all';
    this._filteredSt = this._students.filter(u => {
      const susp = LS.isBlacklisted(u.code), exp = !!u.expiry && new Date(u.expiry) < now;
      if (f === 'suspended' && !susp) return false;
      if (f === 'expired' && !exp) return false;
      if (f === 'active' && (susp || exp)) return false;
      return !q || u.code.toLowerCase().includes(q) || (u.name||'').toLowerCase().includes(q) || (u.dept||'').toLowerCase().includes(q);
    });
    document.querySelectorAll('#student-status-chips [data-f]').forEach(b => b.classList.toggle('a-btn-active', b.dataset.f === f));
    this._renderStudentTable();
  },

  _renderStudentTable() {
    const tbody = document.getElementById('student-table-body');
    if (!tbody) return;
    const all = this._filteredSt, PS = 50, pages = Math.max(1, Math.ceil(all.length / PS));
    this._stPage = Math.min(this._stPage || 0, pages - 1);
    const list = all.slice(this._stPage * PS, this._stPage * PS + PS);
    const host = tbody.closest('table')?.parentElement;
    if (host) {
      let pg = document.getElementById('student-pager');
      if (!pg) { pg = document.createElement('div'); pg.id = 'student-pager'; pg.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;padding:10px;font-size:0.75rem;color:var(--a-text-2)'; host.insertAdjacentElement('afterend', pg); }
      pg.innerHTML = all.length > PS ? `<button class="a-btn a-btn-sm a-btn-outline" ${this._stPage<=0?'disabled':''} onclick="AdminApp.studentPage(-1)">← Previous</button><span>Page ${this._stPage+1} of ${pages} · ${all.length} students</span><button class="a-btn a-btn-sm a-btn-outline" ${this._stPage>=pages-1?'disabled':''} onclick="AdminApp.studentPage(1)">Next →</button>` : '';
    }
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--a-text-3)">No students found.</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map((u, i) => {
      const suspended = LS.isBlacklisted(u.code);
      const expired   = new Date(u.expiry) < new Date();
      const devCount  = LS.deviceCount(u.code);
      const maxDev    = u.maxDevices || 1;
      const hasName   = !!(u.name && u.name.trim());
      const initials  = (hasName ? u.name : u.code).split(' ').map(w=>w[0]||'').join('').slice(0,2).toUpperCase();
      const nameHtml  = hasName
        ? `<span class="${suspended?'a-suspended':''}">${_esc(u.name)}</span>`
        : `<span style="color:var(--a-text-3);font-style:italic">Not yet activated</span>`;
      return `<tr class="a-student-row" onclick="AdminApp.openStudentPanel('${_esc(u.code)}')">
        <td><span class="a-badge ${suspended?'a-badge-gray':expired?'a-badge-red':'a-badge-gold'}">${u.code}</span></td>
        <td><div style="display:flex;align-items:center;gap:8px"><div class="a-avatar">${initials}</div>${nameHtml}</div></td>
        <td><span class="a-badge a-badge-blue">${_esc(u.dept)}</span></td>
        <td>${u.level}${u.entry==='DE'?' <span class="a-badge a-badge-gold" title="Direct Entry">DE</span>':''}${u.track==='EDU'?' <span class="a-badge a-badge-blue" title="Education programme">EDU</span>':''}</td>
        <td style="color:${expired?'var(--a-red)':'var(--a-text-2)'}">${String(u.expiry || '').slice(0, 10)}</td>
        <td>${devCount}/${maxDev} 📱</td>
        <td>${suspended?'<span class="a-badge a-badge-red">Suspended</span>':expired?'<span class="a-badge a-badge-gray">Expired</span>':'<span class="a-badge a-badge-green">Active</span>'}</td>
        <td onclick="event.stopPropagation()">
          <button class="a-btn a-btn-sm ${suspended?'a-btn-green':'a-btn-red'}"
            onclick="AdminApp.toggleSuspend('${_esc(u.code)}');event.stopPropagation()">
            ${suspended?'Reinstate':'Suspend'}
          </button>
        </td>
      </tr>`;
    }).join('');
  },

  filterStudents() { this._stPage = 0; this._applyStudentFilters(); },
  studentPage(d) { this._stPage = Math.max(0, (this._stPage||0) + d); this._renderStudentTable(); },

  openAddStudent() {
    const f = document.getElementById('add-student-form');
    if (f) { f.style.display = f.style.display==='none'?'block':'none'; }
    const c = document.getElementById('ns-cohort'); if (c && !c.value) c.value = AcademicYear.current(LS.getSettings().sessionEndMD);   /* default: the current session */
    this._ensureArchive();
  },
  /* The list of retired codes (so a retired code can never be issued again). Loaded once, refreshed after retire/restore. */
  async _ensureArchive(force) {
    if (this._archive !== undefined && !force) return this._archive;
    const l = await CloudSync.adminArchiveList();
    this._archive = l || (this._archive || []);
    return this._archive;
  },
  closeAddStudent() {
    const f = document.getElementById('add-student-form'); if(f) f.style.display='none';
  },

  async addStudent() {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const code   = (document.getElementById('ns-code')?.value || '').trim();
    const name   = (document.getElementById('ns-name')?.value || '').trim();
    const dept   = (document.getElementById('ns-dept')?.value || '').trim().toUpperCase();
    if (!dept) { toast('⚠ Enter the student\'s department code (e.g. ECO or ECO-EDU).'); return; }
    if (/[,;\s]/.test(dept)) { toast('⚠ A student has ONE department code — no commas or spaces.'); return; }
    const _unk = this._unknownDeptCodes([dept]);
    if (_unk.length && !confirm(`${dept} is not a registered department. The student will see no courses until it exists.\n\nSave anyway?`)) return;
    const level  = document.getElementById('ns-level')?.value || '100L';
    const expiry = document.getElementById('ns-expiry')?.value || '';
    const maxDev = parseInt(document.getElementById('ns-devices')?.value || '1');
    const entry  = document.getElementById('ns-entry')?.value === 'DE' ? 'DE' : 'UTME';
    const track  = document.getElementById('ns-track')?.value === 'EDU' ? 'EDU' : 'MAIN';
    if (!code || !expiry) { toast('⚠ Fill in code and expiry date.'); return; }
    const users = LS.getUsers();
    if (users.find(u => u.code === code)) { toast(`⚠ Code "${code}" already exists.`); return; }
    { const arch = await this._ensureArchive(); if ((arch || []).some(a => a.code === code)) { toast(`⚠ Code "${code}" was retired earlier and is in the archive. Pick a new code (or restore the old one in Lifecycle).`, 6000); return; } }
    const cohort = (document.getElementById('ns-cohort')?.value || '').trim().slice(0, 20);
    /* Name is optional — if left blank, the student's own name entered at
       first login gets written back to this record automatically. */
    users.push({ code, name, dept, level, entry, track, expiry, plan:'Premium', maxDevices: maxDev, createdAt: new Date().toISOString(), ...(cohort ? { cohort } : {}) });
    toast('Saving…', 1500);
    const results = await LS.setUsers(users);
    if (!results.every(Boolean)) {
      toast(`⚠ "${code}" saved on this device but did NOT reach the cloud — students on other devices won't see it yet. Check your connection and the cloud-auth banner, then try again.`, 6000);
      return;
    }
    ['ns-code','ns-name','ns-expiry'].forEach(id => { const e=document.getElementById(id); if(e) e.value=''; });
    LS.resetDevices(code); /* guarantee a fresh code always starts at zero devices registered */
    this.closeAddStudent();
    this.renderStudents();
    _set('stat-students', users.length);
    _set('nav-student-count', users.length);
    LS.logActivity(this._adminUser, `Created access code ${code}`);
    toast(name ? `✓ Access code "${code}" created for ${name}.` : `✓ Access code "${code}" created. Name will be captured on first login.`);
  },

  async toggleSuspend(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const wasBlacklisted = LS.isBlacklisted(code);
    const ok = wasBlacklisted ? await LS.unblacklist(code) : await LS.blacklist(code);
    if (!ok) { toast(`⚠ Could not reach the cloud to update ${code} — check your connection and try again.`, 5000); return; }
    if (wasBlacklisted) {
      LS.logActivity(this._adminUser, `Reinstated ${code}`);
      toast(`✓ ${code} reinstated. Student can log in immediately.`);
    } else {
      LS.logActivity(this._adminUser, `Suspended ${code}`);
      toast(`✓ ${code} suspended. Student kicked out on next page load.`, 4000);
    }
    this.renderStudents();
    /* Update open panel if same student */
    const sp = document.getElementById('student-panel');
    if (sp?.classList.contains('open')) {
      const title = document.getElementById('sp-title');
      if (title?.textContent.includes(code)) this.openStudentPanel(code);
    }
  },

  /* One failing block must never stop a whole panel from opening — show the error in its place instead. */
  _safe(fn, label) {
    try { return fn(); }
    catch (e) { console.error('[Admin] ' + label + ' block failed:', e); return `<div style="border-top:1px solid var(--a-border);padding:12px 0;font-size:0.75rem;color:var(--a-red)">⚠ ${_esc(label)} could not load: ${_esc(e && e.message || String(e))}</div>`; }
  },

  openStudentPanel(code) {
    const users = LS.getUsers();
    const u     = users.find(x => x.code === code);
    if (!u) return;
    const panel = document.getElementById('student-panel');
    const ov    = document.getElementById('student-panel-overlay');
    const body  = document.getElementById('sp-body');
    const title = document.getElementById('sp-title');
    if (!panel || !body) return;
    if (title) title.textContent = u.name || code;
    const suspended = LS.isBlacklisted(code);
    const devCount  = LS.deviceCount(code);
    const badges    = LS.getBadges(code);
    const isViewer  = this._role === 'viewer';
    const disAttr   = isViewer ? 'disabled' : '';
    body.innerHTML = `
      <div style="margin-bottom:18px">
        <div class="a-form-group" style="margin-bottom:10px">
          <label class="a-form-label">Name</label>
          <input class="a-inp" id="sp-name" value="${_esc(u.name)}" placeholder="Not yet activated — captured at first login" ${disAttr}>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
          <div class="a-form-group">
            <label class="a-form-label">Department</label>
            <input class="a-inp" id="sp-dept" value="${_esc(u.dept)}" style="text-transform:uppercase" ${disAttr}>
          </div>
          <div class="a-form-group">
            <label class="a-form-label">Level</label>
            <select class="a-sel" id="sp-level" ${disAttr}>
              ${['100L','200L','300L','400L','500L','ALL'].map(l=>`<option ${u.level===l?'selected':''}>${l}</option>`).join('')}
            </select>
          </div>
          <div class="a-form-group">
            <label class="a-form-label">Entry type</label>
            <select class="a-sel" id="sp-entry" ${disAttr}>
              <option value="UTME" ${u.entry!=='DE'?'selected':''}>Fresh (UTME)</option>
              <option value="DE" ${u.entry==='DE'?'selected':''}>Direct Entry (DE)</option>
            </select>
          </div>
          <div class="a-form-group">
            <label class="a-form-label">Programme</label>
            <select class="a-sel" id="sp-track" ${disAttr}>
              <option value="MAIN" ${u.track!=='EDU'?'selected':''}>Main department</option>
              <option value="EDU" ${u.track==='EDU'?'selected':''}>Education (B.Sc.Ed. / B.A.Ed.)</option>
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
          <div class="a-form-group">
            <label class="a-form-label">Expiry Date</label>
            <input class="a-inp" id="sp-expiry" type="date" value="${String(u.expiry || '').slice(0, 10)}" ${disAttr}>
          </div>
          ${(() => { const _o = (LS.get('oou_admin_depts_v5')||{})[(u.dept||'').toUpperCase()]; const _l = _o && Array.isArray(_o.options) ? _o.options : []; return _l.length ? `<div class="a-form-group"><label class="a-form-label">Field / option</label><select class="a-sel" id="sp-option" ${disAttr}><option value="">— not chosen yet —</option>${_l.map(x => `<option value="${_esc(x)}" ${String(u.option||'').toLowerCase()===String(x).toLowerCase()?'selected':''}>${_esc(x)}</option>`).join('')}</select></div>` : ''; })()}
          <div class="a-form-group">
            <label class="a-form-label">Cohort (entry session)</label>
            <input class="a-inp" id="sp-cohort" value="${_esc(u.cohort || '')}" placeholder="e.g. 2025/2026" maxlength="20" ${disAttr}>
          </div>
          <div class="a-form-group">
            <label class="a-form-label">Semester access</label>
            <select class="a-sel" id="sp-both" ${disAttr}>
              <option value="current" ${u.bothSems?'':'selected'}>Current semester only</option>
              <option value="both" ${u.bothSems?'selected':''}>Both semesters (paid for both)</option>
            </select>
          </div>
          <div class="a-form-group">
            <label class="a-form-label">Max Devices</label>
            <select class="a-sel" id="sp-devices" ${disAttr}>
              ${[1,2,3].map(n=>`<option value="${n}" ${(u.maxDevices||1)===n?'selected':''}>${n} Device${n>1?'s':''}</option>`).join('')}
            </select>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="a-btn a-btn-gold" onclick="AdminApp.saveStudentPanel('${_esc(code)}')" ${disAttr}>💾 Save Changes</button>
          <button class="a-btn a-btn-outline" onclick="AdminApp.resetDevicesFor('${_esc(code)}')">📱 Reset Devices (${devCount}/${u.maxDevices||1})</button>
        </div>
        <div id="sp-devices-list" style="margin-top:10px;font-size:0.75rem;color:var(--a-text-3)">Loading devices…</div>
        ${u.createdAt ? `<div style="margin-top:6px;font-size:0.6875rem;color:var(--a-text-3)">Code created ${_esc(String(u.createdAt).slice(0,10))}</div>` : ''}
      </div>
      <div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
        <div class="a-form-label" style="margin-bottom:8px">Status</div>
        <button class="a-btn a-btn-sm ${suspended?'a-btn-green':'a-btn-red'}"
          onclick="AdminApp.toggleSuspend('${_esc(code)}');AdminApp.openStudentPanel('${_esc(code)}')">
          ${suspended?'✓ Reinstate Student':'⏸ Suspend Student'}
        </button>
      </div>
      ${this._safe(() => this._renderAiPlusSection(code, u, disAttr), 'AI plan')}
      ${this._safe(() => this._renderStudentCoursesSection(code, u, disAttr), 'Courses')}
      <div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
        <div class="a-form-label" style="margin-bottom:8px">Badges (${badges.length})</div>
        <div style="margin-bottom:8px">${badges.length?badges.map(b=>`<span class="a-badge a-badge-gold" style="margin:2px 3px">${b}</span>`).join(''):'<span style="color:var(--a-text-3);font-size:0.75rem">No badges assigned.</span>'}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select class="a-sel" id="sp-badge-sel" style="flex:1">
            ${A.BADGE_OPTS.map(b=>`<option>${b}</option>`).join('')}
          </select>
          <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.addBadgeFromPanel('${_esc(code)}')" ${disAttr}>Assign</button>
          <button class="a-btn a-btn-red a-btn-sm" onclick="AdminApp.removeBadgeFromPanel('${_esc(code)}')" ${disAttr}>Remove</button>
        </div>
      </div>
      ${this._role==='full'?`
      <div style="border-top:1px solid var(--a-border);padding-top:14px">
        <div class="a-form-label" style="margin-bottom:8px;color:var(--a-red)">Retire this code</div>
        <div style="font-size:0.75rem;color:var(--a-text-3);margin-bottom:8px">The code stops working at once and moves to the archive (record, scores and course list are kept — you can restore it in Lifecycle).</div>
        <button class="a-btn a-btn-red a-btn-sm" onclick="AdminApp.deleteStudent('${_esc(code)}')">
          🎓 Retire &amp; Archive Code
        </button>
      </div>`:''}`;
    this._loadPanelDevices(code);
    panel.classList.add('open');
    if (ov) { ov.style.display='block'; requestAnimationFrame(()=>{ ov.style.opacity='1'; ov.style.pointerEvents='all'; }); }
  },

  /* Builds the "📚 Courses" block inside the student panel: a checklist of
     every live course, pre-checked according to the student's department
     default plus any admin overrides. Toggling checkboxes and hitting Save
     writes the diff as { add:[...], remove:[...] } — no JS editing needed. */
  /* The courses this student gets by default: same rules as the student app (department/parent, track, field option, Direct Entry). */
  _studentBaseCourses(u) {
    const dept = (u.dept || '').toUpperCase();
    if (!dept || dept === 'ALL') return [];
    const parent = ((LS.get('oou_admin_depts_v5') || {})[dept] || {}).parent;
    const keys = [dept, parent ? String(parent).toUpperCase() : ''].filter(Boolean);
    const tr = u.track === 'EDU' ? 'EDU' : 'MAIN';
    /* v2.9.6: the default list now matches what the student actually SEES: only their own level, and only the current semester
       unless the admin marked "paid for both". (It used to list the whole department — 100L to 500L, both semesters — e.g. 72 courses.) */
    const myLvl = String(u.level || '').toUpperCase();
    const semCur = _normSem((LS.getSettings() || {}).semester) || 'First';
    const both = !!(u.bothSems === true || u.bothSems === 'true');
    const lvl = c => {
      if (u.entry === 'DE' && Array.isArray(c.deDepts) && c.deDepts.length && c.deDepts.map(x => String(x).toUpperCase()).some(x => keys.includes(x))) return c.deLevel || '200L';
      return _codeLevel(c.code);
    };
    return getLiveCourses().filter(c => {
      const list = (Array.isArray(c.dept) ? c.dept : [c.dept]).map(d => String(d).toUpperCase());
      if (!list.some(d => keys.includes(d))) return false;
      const tags = Array.isArray(c.opt) ? c.opt.map(String) : [];
      const mine = tags.filter(t => t.toUpperCase().startsWith(dept + '|'));
      if (mine.length && !(u.option && mine.some(t => t.slice(dept.length + 1).trim().toLowerCase() === String(u.option).trim().toLowerCase()))) return false;
      if (c.audience === 'EDU' && tr !== 'EDU') return false;
      if (c.audience === 'MAIN' && tr === 'EDU') return false;
      if (u.entry === 'DE' && lvl(c) === '100L') return false;
      if (myLvl && myLvl !== 'ALL' && lvl(c) !== myLvl) return false;
      if (!both) { const cs = _normSem(c.semester); if (cs && cs !== semCur) return false; }
      return true;
    }).map(c => c.code);
  },
  _renderStudentCoursesSection(code, u, disAttr) {
    const dept       = (u.dept || '').toUpperCase();
    const baseList   = this._studentBaseCourses(u);
    const ovr        = LS.getCourseOverrides(code);
    const effective  = new Set([...baseList, ...(ovr.add||[])].filter(c => !(ovr.remove||[]).includes(c)));
    const all        = getLiveCourses().slice().sort((a,b)=>String(a.code).localeCompare(String(b.code)));
    /* v2.9.3: the checklist used to draw EVERY course in the catalogue (thousands of rows) each time a panel opened. Now it draws only the
       assigned/default courses, plus up to 80 search matches; ticks are kept in this._sp so nothing is lost while searching. */
    this._sp = { code, dept, base: new Set(baseList), checked: new Set(dept==='ALL' ? all.map(c=>c.code) : effective), all, dis: disAttr };
    return `<div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
      <div class="a-form-label" style="margin-bottom:6px" id="sp-course-title">📚 Courses (${this._sp.checked.size} assigned)</div>
      <div style="font-size:0.6875rem;color:var(--a-text-3);margin-bottom:8px">${dept==='ALL'?'This student sees every course (department set to ALL).':'Showing what this student sees now: <b>'+_esc(u.level||'their level')+'</b> · <b>'+(u.bothSems?'both semesters':_esc((_normSem((LS.getSettings()||{}).semester)||'First')+' semester only'))+'</b>. "default" = normally included for '+_esc(dept)+'. Search to add a course from another level or semester just for this student — it applies instantly.'}</div>
      ${dept==='ALL' ? '' : `<input class="a-inp" placeholder="Search all ${all.length} courses to add one…" style="margin-bottom:8px;font-size:0.75rem;padding:6px 10px" oninput="AdminApp.filterStudentCourses(this)">
      <div id="sp-course-rows" style="max-height:220px;overflow-y:auto;border:1px solid var(--a-border);border-radius:8px;padding:6px 8px">${this._spRows('')}</div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.saveStudentCourses('${_esc(code)}')" ${disAttr}>💾 Save Course List</button>
        <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.resetStudentCourses('${_esc(code)}')" ${disAttr}>↺ Reset to Default</button>
      </div>`}
    </div>`;
  },

  _spRows(q) {
    const sp = this._sp; if (!sp) return '';
    q = (q || '').toLowerCase().trim();
    let list;
    if (q) {
      list = sp.all.filter(c => (String(c.code) + ' ' + (c.name || '')).toLowerCase().includes(q)).slice(0, 80);
    } else {
      list = sp.all.filter(c => sp.base.has(c.code) || sp.checked.has(c.code));
    }
    if (!list.length) return `<div style="font-size:0.75rem;color:var(--a-text-3);padding:8px 2px">${q ? 'No course matches.' : 'No courses assigned yet — search above to add one.'}</div>`;
    return list.map(c => {
      const on = sp.checked.has(c.code);
      const tag = sp.base.has(c.code) ? '<span style="font-size:0.625rem;color:var(--a-text-3)">default</span>' : (on ? '<span style="font-size:0.625rem;color:var(--a-gold,#E9A915)">extra</span>' : '');
      return `<label class="sp-course-row" style="display:flex;align-items:center;gap:8px;padding:5px 2px;font-size:0.75rem;cursor:pointer">
        <input type="checkbox" data-code="${_esc(c.code)}" ${on?'checked':''} ${sp.dis} onchange="AdminApp._spToggle(this)">
        <span class="a-badge a-badge-gray" style="min-width:70px;text-align:center">${_esc(c.code)}</span>
        <span style="flex:1">${_esc(c.name||c.code)}</span>
        ${tag}
      </label>`;
    }).join('');
  },

  _spToggle(box) {
    const sp = this._sp; if (!sp) return;
    if (box.checked) sp.checked.add(box.dataset.code); else sp.checked.delete(box.dataset.code);
    const t = document.getElementById('sp-course-title'); if (t) t.textContent = `📚 Courses (${sp.checked.size} assigned)`;
  },

  filterStudentCourses(inputEl) {
    const el = document.getElementById('sp-course-rows');
    if (el) el.innerHTML = this._spRows(inputEl.value);
  },

  saveStudentCourses(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const users = LS.getUsers();
    const u = users.find(x => x.code === code);
    if (!u) return;
    const dept     = (u.dept||'').toUpperCase();
    const baseList = this._studentBaseCourses(u);
    if (!this._sp || this._sp.code !== code) { toast('⚠ Reopen the student panel, then save again.'); return; }
    const checked  = this._sp.checked;
    const add    = [...checked].filter(c => !baseList.includes(c));
    const remove = baseList.filter(c => !checked.has(c));
    LS.setCourseOverrides(code, { add, remove });
    LS.logActivity(this._adminUser, `Edited course list for ${code}`);
    toast(`✓ Course list saved for ${code}.`);
    this.openStudentPanel(code);
  },

  resetStudentCourses(code) {
    LS.setCourseOverrides(code, { add: [], remove: [] });
    toast(`✓ ${code} reset to department default courses.`);
    this.openStudentPanel(code);
  },

  /* AI Study Assistant tier — 'aiPlan'/'aiPlanExpiresAt' fields on the
     student record, DELIBERATELY separate from the existing `plan`
     field (which already means something else — a cosmetic "★
     Premium" label shown on the student's profile, unrelated to AI
     gating; reusing it here would have silently changed what that
     label shows for every existing student). Manual only — no
     gateway/webhook, admin confirms payment themselves then taps
     Upgrade, same as every other payment flow in this app. */
  _renderAiPlusSection(code, u, disAttr) {
    const now = Date.now();
    const isExamPass = u.aiPlan === 'exampass' && u.aiPlanExpiresAt && now < u.aiPlanExpiresAt;
    const isPlus = u.aiPlan === 'plus' && u.aiPlanExpiresAt && now < u.aiPlanExpiresAt;
    const examPassBtn = `<button class="a-btn a-btn-sm" style="background:linear-gradient(135deg,#C21F31,#CF2C42);color:#fff;border:none" onclick="AdminApp.activateExamPass('${_esc(code)}')" ${disAttr}>🔥 ${isExamPass?'+7 Days':'Activate Exam Pass (7 days, unlimited)'}</button>`;
    if (isExamPass) {
      const daysLeft = Math.max(0, Math.ceil((u.aiPlanExpiresAt - now) / 86400000));
      return `<div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
        <div class="a-form-label" style="margin-bottom:8px">🤖 AI Study Assistant</div>
        <div style="font-size:0.75rem;color:#ff6b81;margin-bottom:8px">🔥 Exam Pass active — ${daysLeft} day${daysLeft!==1?'s':''} left, unlimited uses (expires ${new Date(u.aiPlanExpiresAt).toLocaleDateString('en-NG')})</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${examPassBtn}
          <button class="a-btn a-btn-red a-btn-sm" onclick="AdminApp.revertToFree('${_esc(code)}')" ${disAttr}>Revert to Free</button>
        </div>
      </div>`;
    }
    if (isPlus) {
      const daysLeft = Math.max(0, Math.ceil((u.aiPlanExpiresAt - now) / 86400000));
      return `<div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
        <div class="a-form-label" style="margin-bottom:8px">🤖 AI Study Assistant</div>
        <div style="font-size:0.75rem;color:var(--a-gold,#E9A915);margin-bottom:8px">💎 Plus active — ${daysLeft} day${daysLeft!==1?'s':''} left (expires ${new Date(u.aiPlanExpiresAt).toLocaleDateString('en-NG')})</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.upgradeToPlus('${_esc(code)}')" ${disAttr}>+30 Days</button>
          ${examPassBtn}
          <button class="a-btn a-btn-red a-btn-sm" onclick="AdminApp.revertToFree('${_esc(code)}')" ${disAttr}>Revert to Free</button>
        </div>
        <div style="font-size:0.6562rem;color:var(--a-text-3);margin-top:6px">⚠ Activating Exam Pass will replace this Plus period — remaining Plus days are not preserved once Exam Pass expires (student falls back to Badge/Free).</div>
      </div>`;
    }
    return `<div style="border-top:1px solid var(--a-border);padding-top:14px;margin-bottom:14px">
      <div class="a-form-label" style="margin-bottom:8px">🤖 AI Study Assistant</div>
      <div style="font-size:0.75rem;color:var(--a-text-3);margin-bottom:8px">Currently: ${LS.getBadges(code).length>0?'⭐ Badge Holder (3 uses/day)':'🆓 Free (1 use/day)'}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.upgradeToPlus('${_esc(code)}')" ${disAttr}>💎 Upgrade to Plus (30 days, 10/day)</button>
        ${examPassBtn}
      </div>
    </div>`;
  },

  upgradeToPlus(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const users = LS.getUsers();
    const u = users.find(x => x.code === code);
    if (!u) return;
    /* "+30 Days" on an already-active Plus student EXTENDS from their
       current expiry (not from now) — confirming a fresh month of
       payment shouldn't shrink time they've already paid for. Only
       falls back to now+30 if they weren't already active. Switching
       FROM an active Exam Pass to Plus starts fresh from now (the two
       are mutually exclusive — see activateExamPass note below). */
    const base = (u.aiPlan === 'plus' && u.aiPlanExpiresAt && u.aiPlanExpiresAt > Date.now()) ? u.aiPlanExpiresAt : Date.now();
    u.aiPlan = 'plus';
    u.aiPlanExpiresAt = base + 30 * 86400000;
    LS.setUsers(users);
    LS.logActivity(this._adminUser, `Upgraded ${code} to AI Study Assistant Plus (30 days)`);
    toast(`✓ ${code} upgraded to Plus — active until ${new Date(u.aiPlanExpiresAt).toLocaleDateString('en-NG')}.`);
    this.openStudentPanel(code);
  },

  /* Exam Week Pass — unlimited daily AI uses for a short paid window
     (default 7 days, priced as a "limited time" upsell distinct from
     the ongoing Plus subscription). Uses the SAME aiPlan/aiPlanExpiresAt
     fields as Plus (just a different string value, 'exampass') since a
     student can only be on one paid tier at a time — activating this
     on an already-Plus student replaces their Plus period rather than
     stacking with it (their remaining Plus days aren't preserved; once
     Exam Pass expires they fall back to Badge/Free, same "no restore
     logic needed" priority-fallthrough design as everywhere else in
     this app). This is flagged directly in the panel UI above so it's
     never a silent surprise. */
  activateExamPass(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const users = LS.getUsers();
    const u = users.find(x => x.code === code);
    if (!u) return;
    const base = (u.aiPlan === 'exampass' && u.aiPlanExpiresAt && u.aiPlanExpiresAt > Date.now()) ? u.aiPlanExpiresAt : Date.now();
    u.aiPlan = 'exampass';
    u.aiPlanExpiresAt = base + 7 * 86400000;
    LS.setUsers(users);
    LS.logActivity(this._adminUser, `Activated Exam Week Pass for ${code} (7 days, unlimited)`);
    toast(`✓ ${code} now has Exam Pass — unlimited uses until ${new Date(u.aiPlanExpiresAt).toLocaleDateString('en-NG')}.`);
    this.openStudentPanel(code);
  },

  revertToFree(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    if (!confirm(`Revert ${code} to Free tier now? They'll immediately drop to their Badge/Free daily limit.`)) return;
    const users = LS.getUsers();
    const u = users.find(x => x.code === code);
    if (!u) return;
    u.aiPlan = 'free';
    u.aiPlanExpiresAt = 0;
    LS.setUsers(users);
    LS.logActivity(this._adminUser, `Reverted ${code} to AI Study Assistant Free tier`);
    toast(`✓ ${code} reverted to Free tier.`);
    this.openStudentPanel(code);
  },

  saveStudentPanel(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const users = LS.getUsers();
    const idx   = users.findIndex(u => u.code === code);
    if (idx < 0) return;
    users[idx].name       = document.getElementById('sp-name')?.value || users[idx].name;
    users[idx].dept       = (document.getElementById('sp-dept')?.value || users[idx].dept).toUpperCase();
    users[idx].level      = document.getElementById('sp-level')?.value || users[idx].level;
    users[idx].expiry     = document.getElementById('sp-expiry')?.value || users[idx].expiry;
    users[idx].entry      = document.getElementById('sp-entry')?.value === 'DE' ? 'DE' : 'UTME';
    users[idx].track      = document.getElementById('sp-track')?.value === 'EDU' ? 'EDU' : 'MAIN';
    users[idx].maxDevices = parseInt(document.getElementById('sp-devices')?.value || '1');
    users[idx].bothSems   = document.getElementById('sp-both')?.value === 'both';
    { const _co = document.getElementById('sp-cohort'); if (_co) { const v = _co.value.trim().slice(0, 20); if (v) users[idx].cohort = v; else delete users[idx].cohort; } }
    { const _op = document.getElementById('sp-option'); if (_op) { if (_op.value) users[idx].option = _op.value; else delete users[idx].option; } }
    LS.setUsers(users);
    this.renderStudents();
    toast(`✓ ${code} updated.`);
  },

  async resetDevicesFor(code) {
    toast('Resetting…', 1200);
    const ok = await LS.resetDevices(code);
    if (!ok) { toast(`⚠ Could not confirm the reset for ${code} reached the cloud — check your connection and try again.`, 5000); return; }
    toast(`✓ Devices reset for ${code}. They can log in on a new device.`);
    this.openStudentPanel(code);
  },

  addBadgeFromPanel(code) {
    const b = document.getElementById('sp-badge-sel')?.value;
    if (!b) return;
    LS.setBadge(code, b);
    toast(`✓ Badge assigned to ${code}.`);
    this.openStudentPanel(code);
  },

  removeBadgeFromPanel(code) {
    const b = document.getElementById('sp-badge-sel')?.value;
    if (!b) return;
    LS.removeBadge(code, b);
    toast(`✓ Badge removed from ${code}.`);
    this.openStudentPanel(code);
  },

  /* v2.9.7: "Delete" is now "Retire & Archive" — nothing is ever lost, and a code can be restored. */
  async deleteStudent(code) {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    if (!confirm(`Retire ${code}?\n\nIt stops working immediately and moves to the archive. You can restore it later in Lifecycle.`)) return;
    toast('Retiring…', 1500);
    const r = await CloudSync.adminRetire([code], 'Retired by admin', '');
    if (!r || !r.retired) { toast(`⚠ ${code} was NOT retired (${r ? 'not found' : 'no connection'}). Nothing changed.`, 6000); return; }
    this._archive = undefined;
    this.closeStudentPanel();
    this.renderStudents();
    _set('stat-students', LS.getUsers().length); _set('nav-student-count', LS.getUsers().length);
    LS.logActivity(this._adminUser, `Retired access code ${code}`);
    toast(`✓ ${code} retired and archived.`);
  },

  /* Devices of one code, shown in the student panel */
  async _loadPanelDevices(code) {
    const el = () => document.getElementById('sp-devices-list');
    const rows = await CloudSync.adminStudentDevices(code);
    const host = el(); if (!host) return;
    if (!rows) { host.textContent = ''; return; }
    if (!rows.length) { host.textContent = 'No device has logged in with this code yet.'; return; }
    const ago = t => { if (!t) return '—'; const d = new Date(t); if (isNaN(d) || d.getFullYear() < 2000) return 'not seen since the upgrade'; const m = Math.round((Date.now() - d) / 60000); return m < 2 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
    host.innerHTML = rows.map(r => `<div style="display:flex;justify-content:space-between;gap:8px;padding:3px 0"><span>📱 ${_esc(r.label || 'Device')} <span style="opacity:.6">…${_esc(r.device_hint || '')}</span></span><span>${_esc(ago(r.last_seen))}</span></div>`).join('');
  },

  /* ═══ LIFECYCLE TAB ═══ cohort view, retire (archive), restore, backup */
  _lc: { cohort: null, sel: new Set(), level: '' },
  async renderLifecycle() {
    const host = document.getElementById('lc-body'); if (!host) return;
    const full = this._role === 'full';
    const users = LS.getUsers();
    const NONE = '— not set —';
    const groups = {};
    users.forEach(u => { const k = u.cohort || NONE; (groups[k] = groups[k] || []).push(u); });
    const keys = Object.keys(groups).sort((a, b) => a === NONE ? 1 : b === NONE ? -1 : b.localeCompare(a));
    if (this._lc.cohort && !groups[this._lc.cohort]) this._lc.cohort = null;
    const chip = k => `<button class="a-btn a-btn-sm ${this._lc.cohort === k ? 'a-btn-gold' : 'a-btn-outline'}" onclick="AdminApp.lcPick(this.dataset.k)" data-k="${_esc(k)}">${_esc(k)} · ${groups[k].length}</button>`;
    let html = `<div class="a-card"><div class="a-card-title">Cohorts (active codes)</div>
      <div style="font-size:0.75rem;color:var(--a-text-3);margin-bottom:10px">A cohort is the session a student was admitted. Pick one, tick the students who have graduated or left, and retire them. Retired codes stop working immediately and are kept in the archive — they can be restored. A code is never retired automatically, and a student signing out never retires or frees anything.</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${keys.length ? keys.map(chip).join('') : '<span style="color:var(--a-text-3)">No active codes.</span>'}</div></div>`;
    const cur = this._lc.cohort;
    if (cur) {
      const lvl = this._lc.level;
      const list = groups[cur].filter(u => !lvl || u.level === lvl).sort((a, b) => String(a.code).localeCompare(String(b.code)));
      const sel = this._lc.sel;
      html += `<div class="a-card"><div class="a-card-title">${_esc(cur)} — ${groups[cur].length} active</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <select class="a-sel" onchange="AdminApp.lcLevel(this.value)" style="max-width:120px"><option value="">All levels</option>${['100L','200L','300L','400L','500L','ALL'].map(l => `<option ${lvl === l ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="a-btn a-btn-sm a-btn-outline" onclick="AdminApp.lcSelectAll(true)">Select all shown</button>
          <button class="a-btn a-btn-sm a-btn-outline" onclick="AdminApp.lcSelectAll(false)">Clear</button>
          <span style="font-size:0.75rem;color:var(--a-text-3)">${sel.size} selected</span>
        </div>
        <div style="max-height:340px;overflow:auto;border:1px solid var(--a-border);border-radius:10px">
          ${list.map(u => `<label style="display:flex;gap:10px;align-items:center;padding:8px 10px;border-bottom:1px solid var(--a-border);cursor:pointer;font-size:0.8125rem">
            <input type="checkbox" ${sel.has(u.code) ? 'checked' : ''} onchange="AdminApp.lcToggle(this.dataset.c,this.checked)" data-c="${_esc(u.code)}">
            <span style="font-weight:600">${_esc(u.code)}</span><span style="flex:1;color:var(--a-text-2)">${_esc(u.name || 'Not yet activated')}</span>
            <span class="a-badge a-badge-blue">${_esc(u.dept)}</span><span>${_esc(u.level)}</span></label>`).join('') || '<div style="padding:14px;color:var(--a-text-3)">No students match.</div>'}
        </div>
        ${full ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:center">
          <select class="a-sel" id="lc-reason" style="max-width:150px"><option>Graduated</option><option>Withdrawn</option><option>Revoked</option><option>Other</option></select>
          <input class="a-inp" id="lc-note" placeholder="Note (optional)" maxlength="300" style="flex:1;min-width:160px">
          <button class="a-btn a-btn-red" onclick="AdminApp.lcRetire()">🎓 Retire selected</button></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center">
          <input class="a-inp" id="lc-setcohort" placeholder="Set cohort for selected, e.g. 2022/2023" maxlength="20" style="flex:1;min-width:200px">
          <button class="a-btn a-btn-outline" onclick="AdminApp.lcSetCohort()">Set cohort</button></div>` : '<div style="margin-top:10px;font-size:0.75rem;color:var(--a-text-3)">Viewer access: read only.</div>'}
      </div>`;
    }
    html += `<div class="a-card"><div class="a-card-title">Archive (retired codes)</div><div id="lc-archive" style="font-size:0.8125rem;color:var(--a-text-3)">Loading…</div></div>`;
    host.innerHTML = html;
    const arch = await this._ensureArchive(true);
    const el = document.getElementById('lc-archive'); if (!el) return;
    if (!arch || !arch.length) { el.textContent = 'Nothing archived yet.'; return; }
    el.innerHTML = arch.map(a => `<div style="display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--a-border);flex-wrap:wrap">
        <span style="font-weight:600">${_esc(a.code)}</span><span style="flex:1;min-width:120px;color:var(--a-text-2)">${_esc(a.name || 'Not yet activated')} · ${_esc(a.dept || '')} ${_esc(a.level || '')}</span>
        <span class="a-badge a-badge-gray">${_esc(a.reason || 'Retired')}</span><span style="font-size:0.6875rem">${_esc(String(a.retired_at || '').slice(0, 10))}</span>
        ${full ? `<button class="a-btn a-btn-sm a-btn-green" data-c="${_esc(a.code)}" onclick="AdminApp.lcRestore(this.dataset.c)">Restore</button>` : ''}</div>`).join('');
  },
  lcPick(k) { this._lc.cohort = this._lc.cohort === k ? null : k; this._lc.sel = new Set(); this.renderLifecycle(); },
  lcLevel(v) { this._lc.level = v; this.renderLifecycle(); },
  lcToggle(code, on) { if (on) this._lc.sel.add(code); else this._lc.sel.delete(code); this.renderLifecycle(); },
  lcSelectAll(on) {
    const users = LS.getUsers().filter(u => (u.cohort || '— not set —') === this._lc.cohort && (!this._lc.level || u.level === this._lc.level));
    users.forEach(u => on ? this._lc.sel.add(u.code) : this._lc.sel.delete(u.code));
    this.renderLifecycle();
  },
  async lcRetire() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const codes = [...this._lc.sel];
    if (!codes.length) { toast('⚠ Tick the students to retire first.'); return; }
    const reason = document.getElementById('lc-reason')?.value || 'Other';
    const note = (document.getElementById('lc-note')?.value || '').trim();
    if (!confirm(`Retire ${codes.length} access code${codes.length > 1 ? 's' : ''} (${reason})?\n\nThey stop working immediately and move to the archive. You can restore them later.`)) return;
    toast('Retiring…', 1500);
    const r = await CloudSync.adminRetire(codes, reason, note);
    if (!r) { toast('⚠ Could not retire — check your connection. Nothing was changed.', 6000); return; }
    this._lc.sel = new Set(); this._archive = undefined;
    _set('stat-students', LS.getUsers().length); _set('nav-student-count', LS.getUsers().length);
    LS.logActivity(this._adminUser, `Retired ${r.retired} access code(s) — ${reason}`);
    toast(`✓ ${r.retired} retired and archived` + ((r.skipped || []).length ? ` (${r.skipped.length} not found)` : '') + '.', 4500);
    this.renderLifecycle();
  },
  async lcRestore(code) {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    if (!confirm(`Restore ${code}? It becomes an active code again (check its expiry date afterwards).`)) return;
    const r = await CloudSync.adminRestore(code);
    if (!r || !r.ok) { toast(r && r.reason === 'exists' ? `⚠ ${code} already exists as an active code.` : `⚠ Could not restore ${code}.`, 5000); return; }
    this._archive = undefined;
    try { const rec = await CloudSync.getLiveDoc('students', code); if (rec) CloudSync.cacheDocLocal('students', code, rec); } catch (e) {}   /* put the restored student back into this admin's copy */
    _set('stat-students', LS.getUsers().length); _set('nav-student-count', LS.getUsers().length);
    LS.logActivity(this._adminUser, `Restored access code ${code}`);
    toast(`✓ ${code} restored.`);
    this.renderLifecycle();
  },
  async lcSetCohort() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const v = (document.getElementById('lc-setcohort')?.value || '').trim().slice(0, 20);
    const codes = [...this._lc.sel];
    if (!v) { toast('⚠ Type the cohort first, e.g. 2022/2023.'); return; }
    if (!codes.length) { toast('⚠ Tick the students first.'); return; }
    const all = LS.getUsers(); let n = 0;
    all.forEach(u => { if (this._lc.sel.has(u.code)) { u.cohort = v; n++; } });
    const res = await LS.setUsers(all);
    if (!res.every(Boolean)) { toast('⚠ Some changes did not reach the cloud — try again.', 5000); return; }
    this._lc.sel = new Set(); this._lc.cohort = v;
    toast(`✓ Cohort set to ${v} for ${n} student${n > 1 ? 's' : ''}.`);
    this.renderLifecycle();
  },
  /* Full backup as one JSON file: active students, course lists, the whole archive */
  async lcBackup() {
    toast('Preparing backup…', 1500);
    const archive = await CloudSync.adminArchiveFull();
    const out = { app: 'OOU StudyPro', exportedAt: new Date().toISOString(), students: LS.getUsers(), courseOverrides: CloudSync.getAll('course_overrides'), archive: archive || [], archiveIncluded: !!archive };
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `oou-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast(archive ? '✓ Backup downloaded.' : '⚠ Backup downloaded WITHOUT the archive (could not read it).', 5000);
  },

  closeStudentPanel() {
    document.getElementById('student-panel')?.classList.remove('open');
    const ov = document.getElementById('student-panel-overlay');
    if (ov) { ov.style.opacity='0'; ov.style.pointerEvents='none'; setTimeout(()=>ov.style.display='none',300); }
  },

  /* ── COURSES ── */
  /* v2.9.3: INSTANT SEARCH. Type any part of a code (spaces, hyphens and the OOU prefix are ignored: "psy267" finds "OOU-PSY 267"),
     a course name or a department — every word must match. Best matches come first. Results appear on every keystroke; 50 rows are
     drawn at a time with "Show 50 more". Level and content chips narrow the list further. */
  _CRS_PS: 50, _crsLimit: 50, _crsLevel: '', _crsContent: '',
  courseSearchInput() { cancelAnimationFrame(this._crsRaf); this._crsRaf = requestAnimationFrame(() => { this._crsLimit = this._CRS_PS; this.renderCourses(); }); },
  courseMore() { this._crsLimit += this._CRS_PS; this.renderCourses(); },
  courseChip(kind, val) { if (kind === 'level') this._crsLevel = this._crsLevel === val ? '' : val; else this._crsContent = this._crsContent === val ? '' : val; this._crsLimit = this._CRS_PS; this.renderCourses(); },
  _crsSub(total, q, has, list) {
    const sub = document.getElementById('course-count-sub'); if (!sub) return;
    sub.textContent = `${total} course${total===1?'':'s'}${q?' matching “'+q+'”':''}` + (has ? ` — ${list.filter(c => has.has(c.code)).length} with content uploaded` : '');
  },
  _crsFilter(q, known) {
    let courses = getLiveCourses();
    if (this._crsLevel) courses = courses.filter(c => _codeLevel(c.code) === this._crsLevel);
    if (known && this._crsContent) courses = courses.filter(c => known.has(c.code) === (this._crsContent === 'has'));
    if (!q) return courses.sort((a,b) => String(a.code).localeCompare(String(b.code)));
    const nq = this._codeKey(q), words = q.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const c of courses) {
      const code = String(c.code), ck = this._codeKey(code), name = (c.name || '').toLowerCase();
      const dept = (Array.isArray(c.dept) ? c.dept.join(',') : (c.dept || '')).toLowerCase();
      const hay = code.toLowerCase() + ' ' + ck.toLowerCase() + ' ' + name + ' ' + dept;
      if (!words.every(w => hay.includes(w) || hay.includes(this._codeKey(w).toLowerCase()))) continue;
      const rank = ck === nq ? 0 : ck.startsWith(nq) ? 1 : ck.includes(nq) ? 2 : name.startsWith(q) ? 3 : 4;
      scored.push([rank, code, c]);
    }
    scored.sort((x, y) => x[0] - y[0] || x[1].localeCompare(y[1]));
    return scored.map(x => x[2]);
  },
  renderCourses() {
    const el = document.getElementById('course-list');
    const q  = (document.getElementById('course-search')?.value || '').toLowerCase().trim();
    const known = AdminIDB._keys ? new Set(AdminIDB._keys) : null;
    const courses = this._crsFilter(q, known);
    const total = courses.length, slice = courses.slice(0, this._crsLimit);
    /* chips (created once, above the list) */
    let chips = document.getElementById('course-chips');
    if (!chips && el) { chips = document.createElement('div'); chips.id = 'course-chips'; chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px'; document.getElementById('course-search')?.insertAdjacentElement('afterend', chips); }
    if (chips) chips.innerHTML = ['100L','200L','300L','400L','500L'].map(l => `<button class="a-btn a-btn-sm ${this._crsLevel===l?'a-btn-gold':'a-btn-outline'}" onclick="AdminApp.courseChip('level','${l}')">${l}</button>`).join('')
      + `<button class="a-btn a-btn-sm ${this._crsContent==='has'?'a-btn-gold':'a-btn-outline'}" onclick="AdminApp.courseChip('content','has')">✓ Has content</button><button class="a-btn a-btn-sm ${this._crsContent==='empty'?'a-btn-gold':'a-btn-outline'}" onclick="AdminApp.courseChip('content','empty')">Empty</button>`;
    const isViewer = this._role === 'viewer';
    this._crsSub(total, q, known, courses);
    if (!el) return;
    /* "show more" (created once, under the list) */
    let pg = document.getElementById('course-pager');
    if (!pg) { pg = document.createElement('div'); pg.id = 'course-pager'; pg.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;padding:10px;font-size:0.75rem;color:var(--a-text-2)'; el.insertAdjacentElement('afterend', pg); }
    pg.innerHTML = total > slice.length ? `<span>Showing ${slice.length} of ${total} — type to narrow</span><button class="a-btn a-btn-sm a-btn-outline" onclick="AdminApp.courseMore()">Show ${this._CRS_PS} more</button>` : (total ? `<span>${total} shown</span>` : '');
    if (!total) { el.innerHTML = '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No courses match your search.</div>'; return; }
    el.innerHTML = slice.map(c => { const k = _esc(c.code); return `
      <div class="a-course-row">
        <div class="a-course-code" style="cursor:pointer" title="Edit icon, color, or rename code"
          onclick="AdminApp.openCoursePanel('${k}')">${_esc(c.icon||'📚')} ${k}</div>
        <input class="a-course-inp" value="${_esc(c.name)}" placeholder="Course name"
          ${isViewer?'disabled':''} onchange="AdminApp.updateCourseField('${k}','name',this.value)">
        <input class="a-course-inp" value="${_esc(Array.isArray(c.dept)?c.dept.join(','):c.dept||'')}"
          placeholder="Depts e.g. ECN,ACC" style="text-transform:uppercase"
          ${isViewer?'disabled':''} onchange="AdminApp.updateCourseField('${k}','dept',this.value.toUpperCase())">
        <div style="font-size:0.6875rem;color:var(--a-text-3)">${_codeLevel(c.code)}</div>
        <select class="a-sel" style="font-size:0.6875rem;padding:4px 6px" ${isViewer?'disabled':''} onchange="AdminApp.updateCourseField('${k}','semester',this.value)">
          <option value="" ${!c.semester?'selected':''}>—</option>
          <option value="First" ${c.semester==='First'?'selected':''}>First</option>
          <option value="Second" ${c.semester==='Second'?'selected':''}>Second</option>
        </select>
        <div data-cbadge="${k}">${!known ? '<span class="a-badge a-badge-gray">…</span>' : known.has(c.code)
          ?'<span class="a-badge a-badge-green">✓ Content</span>'
          :'<span class="a-badge a-badge-gray">Empty</span>'}</div>
        <div style="display:flex;gap:4px">
          <button class="a-btn a-btn-sm a-btn-navy" title="Edit content"
            onclick="AdminApp.jumpToEditor('${k}')">📝</button>
          <button class="a-btn a-btn-sm a-btn-outline" title="Edit icon/color/rename"
            onclick="AdminApp.openCoursePanel('${k}')">🎨</button>
          ${this._role==='full'?`<button class="a-btn a-btn-sm a-btn-red" title="Remove course"
            onclick="AdminApp.removeCourse('${k}')">✕</button>`:''}
        </div>
      </div>`; }).join('');
    /* badges: fill in without blocking the paint */
    AdminIDB.contentKeys().then(keys => {
      if (this._activeTab !== 'courses') return;
      const has = new Set(keys);
      this._crsSub(total, q, has, courses);
      document.querySelectorAll('#course-list [data-cbadge]').forEach(d => {
        d.innerHTML = has.has(d.dataset.cbadge) ? '<span class="a-badge a-badge-green">✓ Content</span>' : '<span class="a-badge a-badge-gray">Empty</span>';
      });
    }).catch(() => {});
  },

  async updateCourseField(code, field, val) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const extra = LS.getExtraCourses();
    const baseIdx = COURSES_BASE.findIndex(c => c.code === code);
    const extraIdx = extra.findIndex(c => c.code === code);
    const processed = field === 'dept'
      ? val.split(',').map(d => d.trim()).filter(Boolean)
      : val;
    if (extraIdx >= 0) {
      extra[extraIdx][field] = processed;
    } else if (baseIdx >= 0) {
      /* Built-in courses live in a hardcoded array, not Supabase — it
         was never actually possible to persist an edit to one. Promote
         it into a real saved record on first edit, carrying over its
         existing fields, so the change actually survives a reload and
         reaches other devices. */
      extra.push({ ...COURSES_BASE[baseIdx], [field]: processed });
    } else {
      return;
    }
    toast('Saving…', 1200);
    const results = await LS.setExtraCourses(extra);
    if (!results.every(Boolean)) {
      toast(`⚠ Change to ${code} did NOT reach the cloud — check your connection and try again.`, 5000);
      return;
    }
    this.renderDepartments();
    this.renderFaculty();
    this.renderArchive();
    toast(`✓ ${code} updated.`, 1800);
  },

  /* ── COURSE EDIT PANEL ──
     Slide panel matching the exact same open/close pattern as the
     Student Details panel: #course-panel / #course-panel-overlay,
     toggled via the 'open' class, filled by a render function that
     rebuilds #cp-body's innerHTML. Reachable by tapping a course's
     icon or code in the Courses tab, or its new 🎨 Edit button. */
  _cpColor: null,
  _cpIcon:  null,

  openCoursePanel(code) {
    const c = getLiveCourses().find(x => x.code === code);
    if (!c) return;
    this._cpIcon  = c.icon  || '📚';
    this._cpColor = c.color || '#3B6ED4';
    const panel = document.getElementById('course-panel');
    const ov    = document.getElementById('course-panel-overlay');
    const title = document.getElementById('cp-title');
    if (!panel) return;
    if (title) title.textContent = `${c.icon||'📚'} ${c.code}`;
    this._renderCoursePanelBody(c);
    panel.classList.add('open');
    if (ov) { ov.style.display='block'; requestAnimationFrame(()=>ov.style.opacity='1'); ov.style.pointerEvents='auto'; }
  },

  closeCoursePanel() {
    document.getElementById('course-panel')?.classList.remove('open');
    const ov = document.getElementById('course-panel-overlay');
    if (ov) { ov.style.opacity='0'; ov.style.pointerEvents='none'; setTimeout(()=>ov.style.display='none',300); }
  },

  _renderCoursePanelBody(c) {
    const body = document.getElementById('cp-body');
    if (!body) return;
    const isViewer = this._role === 'viewer';
    const disAttr  = isViewer ? 'disabled' : '';
    body.innerHTML = `
      <div class="a-form-group" style="margin-bottom:10px">
        <label class="a-form-label">Course Name</label>
        <input class="a-inp" id="cp-name" value="${_esc(c.name)}" ${disAttr}>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
        <div class="a-form-group">
          <label class="a-form-label">Departments</label>
          <input class="a-inp" id="cp-depts" style="text-transform:uppercase" value="${Array.isArray(c.dept)?c.dept.join(','):c.dept||''}" ${disAttr}>
        </div>
        <div class="a-form-group" style="grid-column:1/-1">
          <label class="a-form-label">Field/option tags (optional) — e.g. FAA|Painting, FAA|Pottery</label>
          <input class="a-inp" id="cp-opt" value="${_esc(Array.isArray(c.opt)?c.opt.join(', '):'')}" placeholder="leave empty = shown to every student of the department" ${disAttr}>
        </div>
        <div class="a-form-group">
          <label class="a-form-label">Semester</label>
          <select class="a-sel" id="cp-semester" ${disAttr}>
            <option value="" ${!c.semester?'selected':''}>Not set</option>
            <option value="First" ${c.semester==='First'?'selected':''}>First</option>
            <option value="Second" ${c.semester==='Second'?'selected':''}>Second</option>
          </select>
        </div>
      </div>
      <div class="a-form-group" style="margin-bottom:10px">
        <label class="a-form-label">Who takes this course?</label>
        <select class="a-sel" id="cp-audience" ${disAttr}>
          <option value="" ${!c.audience?'selected':''}>Everyone in the department</option>
          <option value="EDU" ${c.audience==='EDU'?'selected':''}>Education-programme students only</option>
          <option value="MAIN" ${c.audience==='MAIN'?'selected':''}>Main-department students only (not Education)</option>
        </select>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
        <div class="a-form-group">
          <label class="a-form-label">Direct Entry level</label>
          <select class="a-sel" id="cp-de-level" ${disAttr}>
            ${[['','Same as normal'],['200L','200L'],['300L','300L']].map(([v,t])=>`<option value="${v}" ${(c.deDepts&&c.deDepts.length?(c.deLevel||'200L'):'')===v?'selected':''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="a-form-group">
          <label class="a-form-label">…for these departments</label>
          <input class="a-inp" id="cp-de-depts" type="text" placeholder="e.g. ECN (blank = none)" value="${_esc((c.deDepts||[]).join(', '))}" style="text-transform:uppercase" ${disAttr}>
        </div>
      </div>

 <div class="a-form-label" style="margin-bottom:6px">Icon <span style="font-weight:400;color:var(--a-text-3)">— paste any emoji</span></div>
      <input id="cp-icon-custom" class="a-inp" type="text" maxlength="16" value="${_esc(this._cpIcon)}" placeholder="Type or paste any emoji…" oninput="AdminApp._typeCpIcon(this.value)" style="font-size:1.375rem;text-align:center;margin-bottom:8px;max-width:180px" ${disAttr}>

      <div class="a-form-label" style="margin-bottom:6px">Color</div>
      <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px">
        <input type="color" id="cp-color-input" value="${this._cpColor}" ${disAttr}
          style="width:56px;height:56px;border-radius:12px;border:2px solid var(--a-border);cursor:pointer;padding:0;background:none"
          oninput="AdminApp._pickCpColor(this.value)">
        <div style="font-size:0.75rem;color:var(--a-text-2)">
          Tap the swatch to open your device's color picker — dial in any exact shade, drag the hue slider, or type a hex code directly.
          <div style="margin-top:4px;font-family:monospace;font-weight:700;color:var(--a-text-1)" id="cp-color-hex">${this._cpColor}</div>
        </div>
      </div>

      <button class="a-btn a-btn-gold" style="width:100%;margin-bottom:18px" ${disAttr}
        onclick="AdminApp.saveCoursePanel('${c.code}')">💾 Save Changes</button>

      <div style="border-top:1px solid var(--a-border);padding-top:14px">
        <div class="a-form-label" style="margin-bottom:6px">Rename Course Code</div>
        <div class="a-page-sub" style="margin-bottom:8px;font-size:0.6875rem">
          Careful — moves this course's uploaded content (notes/textbook/questions) to the new code, then removes the old one. Typo fixes belong here, not in the name field above.
        </div>
        <div style="display:flex;gap:8px">
          <input class="a-inp" id="cp-rename-code" placeholder="e.g. SOC106" style="text-transform:uppercase;flex:1" ${disAttr}>
          <button class="a-btn a-btn-outline" ${disAttr} onclick="AdminApp.renameCourseCode('${c.code}')">Rename</button>
        </div>
      </div>`;
  },

  _typeCpIcon(v) { const g = _firstGlyph(v); if (g) this._cpIcon = g; },
  _pickCpColor(hex) {
    this._cpColor = hex;
    const readout = document.getElementById('cp-color-hex');
    if (readout) readout.textContent = hex;
  },

  async saveCoursePanel(code) {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const name = (document.getElementById('cp-name')?.value || '').trim();
    const depts = (document.getElementById('cp-depts')?.value || '').toUpperCase().split(',').map(d=>d.trim()).filter(Boolean);
    { const u = this._unknownDeptCodes(depts); if (u.length && !confirm(`Not registered departments: ${u.join(', ')}.\n\nSave anyway?`)) return; }
    const semester = document.getElementById('cp-semester')?.value || '';
    const optTags = (document.getElementById('cp-opt')?.value || '').split(',').map(x=>x.trim()).filter(Boolean);
    const audience = document.getElementById('cp-audience')?.value || '';
    const deLevel = document.getElementById('cp-de-level')?.value || '';
    const deDepts = deLevel ? (document.getElementById('cp-de-depts')?.value || '').toUpperCase().split(',').map(d=>d.trim()).filter(Boolean) : [];
    if (!name || !depts.length) { toast('⚠ Name and at least one department are required.'); return; }
    const chosenHex = this._cpColor || '#3B6ED4';
    const chosenBg = _hexToRgba(chosenHex, 0.12);
    const extra = LS.getExtraCourses();
    const baseIdx  = COURSES_BASE.findIndex(c => c.code === code);
    const extraIdx = extra.findIndex(c => c.code === code);
    const updated = {
      ...(extraIdx >= 0 ? extra[extraIdx] : baseIdx >= 0 ? COURSES_BASE[baseIdx] : { code }),
      code, name, dept: depts, semester, icon: this._cpIcon, color: chosenHex, bg: chosenBg,
      deLevel: deDepts.length ? deLevel : '', deDepts, audience,
    };
    if (optTags.length) updated.opt = optTags; else delete updated.opt;
    if (extraIdx >= 0) extra[extraIdx] = updated; else extra.push(updated);
    toast('Saving…', 1200);
    const results = await LS.setExtraCourses(extra);
    if (!results.every(Boolean)) {
      toast(`⚠ Changes to ${code} did NOT reach the cloud — check your connection and try again.`, 5000);
      return;
    }
    this.renderCourses();
    this.renderDepartments();
    this.renderFaculty();
    this.renderArchive();
    LS.logActivity(this._adminUser, `Edited course ${code} (icon/color/name/depts)`);
    toast(`✓ ${code} updated.`);
    this.closeCoursePanel();
  },

  /* ── Rename course code — kept deliberately separate from the regular
     save above. Renaming a course code isn't just a field edit: it has
     to move the course's uploaded content (course_content/textbook/
     qbank, each keyed by the OLD code in Supabase) over to the NEW
     code, then delete the old docs — never the other way around, so a
     failed copy never destroys the only copy of a course's content. */
  async renameCourseCode(oldCode) {
    if (this._role !== 'full') { toast('⚠ Full access required to rename a course code.'); return; }
    const newCode = (document.getElementById('cp-rename-code')?.value || '').trim().toUpperCase();
    if (!newCode) { toast('⚠ Enter the corrected course code.'); return; }
    if (newCode === oldCode) { toast('⚠ That’s the same code — nothing to rename.'); return; }
    if (getLiveCourses().find(c => c.code === newCode)) { toast(`⚠ ${newCode} already exists — pick a different code or remove it first.`); return; }
    if (!confirm(`Rename ${oldCode} → ${newCode}? This moves its uploaded content to the new code and removes ${oldCode}.`)) return;

    toast('Renaming…', 2000);
    try {
      /* 1) Copy content docs to the new code FIRST — nothing is deleted
            until every copy has actually succeeded. */
      const content = await AdminIDB.get(oldCode);
      if (content) {
        const ok = await AdminIDB.set(newCode, { ...content, metadata: { ...(content.metadata||{}), code: newCode } });
        if (!ok) { toast(`⚠ Could not copy ${oldCode}'s content to ${newCode} — rename aborted, nothing was changed.`, 6000); return; }
      }
      /* 2) Move the catalogue entry itself. */
      const extra = LS.getExtraCourses();
      const baseIdx  = COURSES_BASE.findIndex(c => c.code === oldCode);
      const extraIdx = extra.findIndex(c => c.code === oldCode);
      const source = extraIdx >= 0 ? extra[extraIdx] : baseIdx >= 0 ? COURSES_BASE[baseIdx] : { code: oldCode, name: oldCode, dept: [], icon:'📚', color:'#3B6ED4', bg:'rgba(59,110,212,0.12)' };
      const renamed = { ...source, code: newCode };
      const nextExtra = extraIdx >= 0 ? extra.filter((_,i)=>i!==extraIdx) : extra.slice();
      nextExtra.push(renamed);
      const results = await LS.setExtraCourses(nextExtra);
      if (!results.every(Boolean)) {
        toast(`⚠ ${newCode} catalogue entry did not reach the cloud — check your connection. Content was copied but the rename is incomplete; try again.`, 7000);
        return;
      }
      if (baseIdx >= 0) COURSES_BASE.splice(baseIdx, 1);
      /* 3) Only now remove the old content — the new copy is confirmed saved. */
      if (content) await AdminIDB.del(oldCode);

      this.renderCourses();
      this.renderDepartments();
      this.renderFaculty();
      this.renderArchive();
      LS.logActivity(this._adminUser, `Renamed course ${oldCode} → ${newCode}`);
      toast(`✓ ${oldCode} renamed to ${newCode}.`, 4000);
      this.closeCoursePanel();
    } catch (e) {
      console.error('[renameCourseCode] failed:', e);
      toast('⚠ Rename failed unexpectedly — check the console and try again.', 6000);
    }
  },

  /* Faculty tab → clicking a department should list its courses for full
     CRUD (rename/delete/edit content), not open the raw JSON editor for
     the department code itself (which isn't a real course). The Courses
     tab already has full rename/delete/edit-content actions per row, so
     we just jump there filtered to this department instead of duplicating
     that UI. */
  viewDeptCourses(deptCode) {
    this.goTab('courses');
    const inp = document.getElementById('course-search');
    if (inp) inp.value = deptCode;
    this.renderCourses();
    toast(`Showing ${deptCode} courses — rename, delete, or edit content below.`, 3000);
  },

  /* The editor code downloads the first time it is needed. */
  async _ed() {
    if (typeof VscEditor === 'undefined') { toast('⚠ The editor did not load — reload the page (check your connection).'); return false; }
    return true;
  },

  jumpToEditor(code) {
    document.getElementById('ed-code').value = code;
    this.goTab('editor');
    this.editorLoad();
  },

  openAddCourse()  {
    const f=document.getElementById('add-course-form'); if(f) f.style.display='block';
    this._ncIcon = '📚';
    this._renderNcIconPicker();
  },
  closeAddCourse() { const f=document.getElementById('add-course-form'); if(f) f.style.display='none'; },

  /* ── Icon dropdown inline in the Add Course form ──
     Was a plain text field, which meant picking an icon required
     leaving the form, tapping over to the Icons tab, copying one,
     then tapping back and pasting. This renders the same icon library
     as a small inline dropdown right under the field — pick, done. */
  _ncIcon: '📚',
  _renderNcIconPicker() { const i = document.getElementById('nc-icon-input'); if (i) i.value = this._ncIcon; },
  _typeNcIcon(v) { const g = _firstGlyph(v); if (g) { this._ncIcon = g; this._renderNcIconPicker(); } },

  async addCourse() {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const code  = (document.getElementById('nc-code')?.value || '').replace(/\s+/g, '').toUpperCase();   /* "ECO 101" and "eco101" are the same course */
    const name  = (document.getElementById('nc-name')?.value || '').trim();
    const depts = (document.getElementById('nc-depts')?.value || '').toUpperCase().split(',').map(d=>d.trim()).filter(Boolean);
    { const u = this._unknownDeptCodes(depts); if (u.length && !confirm(`Not registered departments: ${u.join(', ')}.\n\nCreate anyway?`)) return; }
    const semester = document.getElementById('nc-semester')?.value || '';
    const icon  = this._ncIcon || '📚';
    if (!code || !name || !depts.length) { toast('⚠ Fill in code, name, and at least one department.'); return; }
    const dupe = getLiveCourses().find(c => _normCourseCode(c.code) === code);
    if (dupe) { toast(`⚠ ${dupe.code} already exists${dupe.name ? ' (“' + dupe.name + '”)' : ''} — nothing was created. Open it in the list to edit it, or use "Share courses" / the department box to give it to another department.`, 7000); return; }
    const extra = LS.getExtraCourses();
    /* Randomized starting color (never the same blue every time) — from
       an unlimited hue range now, not a fixed 12-swatch list. The admin
       can still fine-tune it any time via the Course Edit panel's color
       picker (🎨). */
    const swatch = randomAccentColor();
    extra.push(semester ? { code, name, icon, dept: depts, semester, color:swatch.hex, bg:swatch.bg } : { code, name, icon, dept: depts, color:swatch.hex, bg:swatch.bg });
    toast('Saving…', 1500);
    const results = await LS.setExtraCourses(extra);
    if (!results.every(Boolean)) {
      toast(`⚠ "${code}" saved on this device but did NOT reach the cloud — it will vanish on reload. Check your connection and try again.`, 6000);
      return;
    }
    ['nc-code','nc-name','nc-depts'].forEach(id => { const e=document.getElementById(id); if(e) e.value=''; });
    this._ncIcon = '📚'; this._renderNcIconPicker();
    this.closeAddCourse();
    /* Courses, Departments, Faculty, and Archive all read the exact
       same live course list — refresh all four together so a new
       course never appears in one and not the others. */
    this.renderCourses();
    this.renderDepartments();
    this.renderFaculty();
    this.renderArchive();
    LS.logActivity(this._adminUser, `Added course ${code}`);
    toast(`✓ ${code} added to catalogue. Upload content via Content Editor.`);
  },

  async removeCourse(code) {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    if (!confirm(`Remove ${code} from the catalogue? This also permanently deletes its uploaded content (notes/questions).`)) return;
    const extra = LS.getExtraCourses().filter(c => c.code !== code);
    toast('Removing…', 1200);
    const results = await LS.setExtraCourses(extra);
    if (!results.every(Boolean)) {
      toast(`⚠ Could not confirm removal of ${code} — check your connection and try again.`, 5000);
      return;
    }
    /* Remove from base array too if it was there */
    const bi = COURSES_BASE.findIndex(c => c.code === code);
    if (bi >= 0) COURSES_BASE.splice(bi, 1);
    await AdminIDB.del(code);
    this.renderCourses();
    this.renderDepartments();
    this.renderFaculty();
    this.renderArchive();
    LS.logActivity(this._adminUser, `Removed course ${code} and its content`);
    toast(`✓ ${code} and its content removed.`);
  },

  /* ── CONTENT EDITOR ── */
  /* v2.9.3: "PSY267", "psy 267" and "OOU-PSY267" are the same course. Find the existing record; never silently create a second one. */
  _codeKey(c) { return String(c || '').toUpperCase().replace(/[\s\-_.]/g, '').replace(/^OOU/, ''); },
  _resolveEditorCode(typed) {
    typed = String(typed || '').trim().toUpperCase();
    const key = this._codeKey(typed); if (!key) return null;
    const known = new Set(getLiveCourses().map(c => c.code)); (AdminIDB._keys || []).forEach(k => known.add(k));
    if (known.has(typed)) return typed;
    const matches = [...known].filter(c => this._codeKey(c) === key);
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      const n = parseInt(prompt(`More than one course matches "${typed}":\n\n` + matches.map((m, i) => `${i + 1}. ${m}`).join('\n') + '\n\nType the number to open:'), 10);
      return matches[n - 1] || null;
    }
    return confirm(`No course "${typed}" exists yet.\n\nOK = start a NEW course with this code\nCancel = stop`) ? typed : null;
  },

  async editorLoad() {
    if (!(await this._ed())) return;
    const typedRaw = (document.getElementById('ed-code')?.value || '').trim();
    if (!typedRaw) { toast('⚠ Enter a course code first.'); return; }
    const code = this._resolveEditorCode(typedRaw);
    if (!code) { toast('No course opened.'); return; }
    const edIn = document.getElementById('ed-code'); if (edIn) edIn.value = code;
    { /* bring the editor back if it was closed or minimized with the window buttons */
      const w = document.querySelector('.vsc-editor-wrap');
      if (w) { w.style.display = ''; w.classList.remove('minimized'); w.scrollIntoView({behavior:'smooth', block:'nearest'}); }
    }
    const tab = document.getElementById('vsc-tab-label');
    if (tab) tab.textContent = `${code}.json`;
    const lbl = document.getElementById('ed-course-label');
    if (lbl) { lbl.textContent = `Loading ${code}…`; lbl.style.display='block'; }
    const data = await AdminIDB.get(code);
    if (data && data.metadata) {
      const view = { ...data }; delete view.code;   /* top-level copy of the code is storage-only (metadata.code is the one you edit); the save layer adds it back */
      VscEditor.setValue(JSON.stringify(CourseJsonOrder.apply(view), null, 2));   /* json key order 🏷️ — metadata first */
      if (lbl) lbl.textContent = `✓ Editing: ${code} — ${(data.qbank||[]).length} questions, ${(data.notes||[]).length} notes weeks`;
    } else {
      const skeleton = { metadata:{ code, title:'', level:_codeLevel(code), dept:'', semester:(_courseSemester(code)?_semNum(_courseSemester(code)):''), weeks:12, description:'' }, notes:[], textbook:[], qbank:[] };
      VscEditor.setValue(JSON.stringify(skeleton, null, 2));
      if (lbl) lbl.textContent = `New file: ${code} — paste your content then save`;
    }
  },

  async editorSave() {
    if (!(await this._ed())) return;
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const typedRaw = (document.getElementById('ed-code')?.value || '').trim();
    if (!typedRaw) { toast('⚠ Enter a course code first.'); return; }
    const code = this._resolveEditorCode(typedRaw);
    if (!code) { toast('Save cancelled.'); return; }
    const edIn = document.getElementById('ed-code'); if (edIn) edIn.value = code;
    if (!VscEditor.isValid()) { toast('⚠ Fix JSON errors before saving.'); return; }
    const btn = document.getElementById('ed-save-btn');
    if (btn) { btn.disabled=true; btn.textContent='💾 Saving…'; }
    try {
      const parsed = CourseJsonOrder.apply(JSON.parse(VscEditor.getValue()));
      if (!parsed.metadata) throw new Error('Missing metadata field');
      if (!parsed.qbank)    throw new Error('Missing qbank field');
      /* Semester can be set in two places (course record + this JSON). Keep them the same. */
      { const jsonSem = _normSem(parsed.metadata.semester);
        const rec = LS.getExtraCourses().find(x => x.code === code) || COURSES_BASE.find(x => x.code === code);
        const recSem = _normSem(rec && rec.semester);
        if (jsonSem && rec && jsonSem !== recSem) {
          if (!recSem || confirm(`This content says "${jsonSem} semester" but the course is set to "${recSem} semester".\n\nOK = change the course to ${jsonSem}\nCancel = keep the course as ${recSem} (the content is saved as ${recSem})`)) {
            await this.updateCourseField(code, 'semester', jsonSem);
          } else { parsed.metadata.semester = _semNum(recSem); }
        } else if (!jsonSem && rec) { parsed.metadata.semester = recSem ? _semNum(recSem) : ''; }
        if (_normSem(parsed.metadata.semester)) parsed.metadata.semester = _semNum(_normSem(parsed.metadata.semester));
      }
      const ok = await AdminIDB.set(code, parsed);
      if (ok) {
        toast(`✓ ${code} saved. ${(parsed.qbank||[]).length} questions live immediately.`, 4000);
        const lbl = document.getElementById('ed-course-label');
        if (lbl) lbl.textContent = `✓ Saved: ${code} — ${(parsed.qbank||[]).length} questions`;
        this.renderCourses();
        LS.logActivity(this._adminUser, `Saved content for ${code} (${(parsed.qbank||[]).length} questions)`);
        /* Auto-close back to Courses so the editor doesn't sit open after a
           successful save — give the toast a beat to be seen first. */
        setTimeout(() => this.goTab('courses'), 700);
      } else if (AdminIDB.lastConflict) {
        toast(`⚠ ${code} was saved by someone else (or in another tab) after you opened it. NOTHING was overwritten. Copy your edit if you need it, re-open ${code} to see the newer version, then save again.`, 9000);
      } else { toast('⚠ Save failed. Please try again.'); }
    } catch(e) { toast(`⚠ ${e.message}`, 5000); }
    finally { if(btn){btn.disabled=false;btn.textContent='💾 Save — Goes Live Instantly';} }
  },

  async editorClear() {
    if (!(await this._ed())) return;
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const code = (document.getElementById('ed-code')?.value || '').trim().toUpperCase();
    if (!code) { toast('⚠ Enter a course code first.'); return; }
    if (!confirm(`Remove all content for ${code}? Students will see "Coming soon".`)) return;
    await AdminIDB.del(code);
    VscEditor.setValue('');
    const lbl = document.getElementById('ed-course-label');
    if (lbl) lbl.textContent = `${code} content cleared.`;
    toast(`✓ ${code} content removed.`);
    this.renderCourses();
  },

  async editorFormat() { if (!(await this._ed())) return; VscEditor.format(); },

  /* Insert Image — uploads to Supabase Storage (see cloud-sync.js →
     uploadFile()), then drops {{img:URL}} into a SPECIFIC field the
     admin picked — a note week, a textbook chapter, a quiz question,
     or that question's explanation — instead of wherever the cursor
     happened to be sitting in raw JSON. The image itself never touches
     Supabase — only this small text marker does, which is what keeps
     course_content/textbook/qbank documents from ever approaching
     the database's ~1MB-per-record comfort limit no matter how many diagrams a
     course ends up with. */
  async openImageInsertModal() {
    if (!(await this._ed())) return;
    const warn = document.getElementById('img-target-warn');
    const sel = document.getElementById('img-target-sel');
    let parsed;
    try { parsed = JSON.parse(VscEditor.getValue()); }
    catch (e) {
      toast('⚠ Fix the JSON errors first — I need valid JSON to know where things are before I can point an image at a specific spot.', 5000);
      return;
    }
    const opts = [];
    (parsed.notes || []).forEach((wk, i) => opts.push({ label: `📅 Week ${wk.week ?? i+1} Notes — ${(wk.title||'').slice(0,40)}`, kind: 'note', i }));
    (parsed.textbook || []).forEach((ch, i) => opts.push({ label: `📖 Textbook — ${(ch.ch||'Chapter '+(i+1)).slice(0,40)}`, kind: 'textbook', i }));
    (parsed.qbank || []).forEach((q, i) => {
      opts.push({ label: `❓ Q${i+1} (question) — ${(q.q||'').slice(0,36)}…`, kind: 'q', i });
      if (q.why) opts.push({ label: `💡 Q${i+1} (explanation)`, kind: 'why', i });
    });
    if (!opts.length) {
      toast('⚠ Add at least one week of notes, a textbook chapter, or a quiz question first — there\'s nowhere to point the image at yet.', 5000);
      return;
    }
    sel.innerHTML = opts.map((o, idx) => `<option value="${idx}">${_esc(o.label)}</option>`).join('');
    this._imgInsertOpts = opts;
    if (warn) warn.textContent = '';
    document.getElementById('img-insert-file').value = '';
    document.getElementById('img-insert-caption').value = '';
    document.getElementById('img-insert-overlay').style.display = 'flex';
  },
  closeImageInsertModal() {
    document.getElementById('img-insert-overlay').style.display = 'none';
  },
  async confirmInsertImage() {
    if (!(await this._ed())) return;
    const sel = document.getElementById('img-target-sel');
    const fileInput = document.getElementById('img-insert-file');
    const captionInput = document.getElementById('img-insert-caption');
    const btn = document.getElementById('img-insert-confirm-btn');
    const file = fileInput.files && fileInput.files[0];
    const opt = this._imgInsertOpts && this._imgInsertOpts[+sel.value];

    if (!file) { toast('⚠ Choose an image file first.', 2500); return; }
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { toast('⚠ JPG, PNG, or WEBP images only.', 3000); return; }
    if (file.size > 2 * 1024 * 1024) { toast('⚠ Max image size is 2MB — resize or compress it first.', 4000); return; }
    if (!opt) { toast('⚠ Pick where this image should go.', 2500); return; }

    const code = (document.getElementById('ed-code')?.value || '').trim().toUpperCase() || 'general';
    const originalText = btn.textContent;
    btn.textContent = 'Uploading…'; btn.disabled = true; btn.style.opacity = '0.6';
    const url = await CloudSync.uploadFile(`course-images/${code}`, file);
    btn.textContent = originalText; btn.disabled = false; btn.style.opacity = '1';
    if (!url) { toast('⚠ Upload failed — check your connection and try again.', 4000); return; }

    /* Re-parse right before applying — if the admin edited the raw
       JSON while this modal was open, we want the CURRENT structure,
       not a stale one that could point the marker at the wrong field
       or throw an index out of range. */
    let parsed;
    try { parsed = JSON.parse(VscEditor.getValue()); }
    catch (e) { toast('⚠ The JSON changed and is no longer valid — image was uploaded (it\'s not lost), but I couldn\'t insert the marker. Fix the JSON and try Insert Image again with the same file if needed.', 7000); return; }

    const caption = captionInput.value.trim();
    const marker = caption ? `{{img:${url}|${caption}}}` : `{{img:${url}}}`;
    try {
      if (opt.kind === 'note') {
        const wk = parsed.notes[opt.i];
        if (!wk) throw new Error('Week no longer exists');
        wk.content = wk.content || [];
        wk.content.push({ p: marker });
      } else if (opt.kind === 'textbook') {
        const ch = parsed.textbook[opt.i];
        if (!ch) throw new Error('Chapter no longer exists');
        ch.body = (ch.body || '') + '\n' + marker;
      } else if (opt.kind === 'q') {
        const q = parsed.qbank[opt.i];
        if (!q) throw new Error('Question no longer exists');
        q.q = (q.q || '') + '\n' + marker;
      } else if (opt.kind === 'why') {
        const q = parsed.qbank[opt.i];
        if (!q) throw new Error('Question no longer exists');
        q.why = (q.why || '') + '\n' + marker;
      }
    } catch (e) {
      toast(`⚠ Could not insert — ${e.message}. The image was uploaded and its URL is: ${url}`, 8000);
      return;
    }
    VscEditor.setValue(JSON.stringify(parsed, null, 2));
    this.closeImageInsertModal();
    toast('✓ Image uploaded and inserted — remember to hit Save to make it live.', 4000);
  },

  async editorCopy() {
    if (!(await this._ed())) return;
    const val = VscEditor.getValue();
    if (!val) { toast('⚠ Nothing to copy.'); return; }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(val).then(() => toast('✓ Copied to clipboard.'));
    } else {
      const el = document.createElement('textarea');
      el.value = val; el.style.cssText='position:fixed;opacity:0';
      document.body.appendChild(el); el.select();
      try { document.execCommand('copy'); toast('✓ Copied.'); } catch {}
      document.body.removeChild(el);
    }
  },

  /* ── SETTINGS ── */
  loadSettings() {
    const s = LS.getSettings();
    const g = id => document.getElementById(id);
    if (g('s-session')) g('s-session').value = AcademicYear.current(s.sessionEndMD);   /* automatic — follows the calendar */
    if (g('s-sem-view')) g('s-sem-view').value = s.semesterView || 'switch';
    if (g('s-semester'))  g('s-semester').value  = s.semester  || 'First Semester';
    if (g('s-exam-date')) g('s-exam-date').value = s.examDate  || '';
    const ac = LS.getAccess();
    if (g('ac-locked'))  g('ac-locked').checked = !!ac.studentLoginLocked;
    if (g('ac-message')) g('ac-message').value  = ac.message || '';
    this.refreshAccessBadge();
    this.renderActivityLog();
  },

  /* Every write action (course/dept/faculty/student CRUD, saves, logins)
     is stamped with the Admin ID that made it, via LS.logActivity() —
     this is what "tied to the admin identity, not just a browser" means. */
  renderActivityLog() {
    const el = document.getElementById('activity-log-list'); if (!el) return;
    const log = LS.getActivity();
    if (!log.length) { el.innerHTML = '<div style="color:var(--a-text-3);font-size:0.7812rem;padding:10px 0">No activity recorded yet.</div>'; return; }
    el.innerHTML = log.slice(0, 40).map(e => `
      <div style="display:flex;gap:10px;align-items:baseline;padding:7px 0;border-bottom:1px solid var(--a-border);font-size:0.7812rem">
        <span class="a-badge a-badge-gold" style="flex-shrink:0">${_esc(e.user||'—')}</span>
        <span style="color:var(--a-text-1);flex:1">${_esc(e.action||'')}</span>
        <span style="color:var(--a-text-3);font-size:0.6875rem;flex-shrink:0">${new Date(e.ts).toLocaleString()}</span>
      </div>`).join('');
  },

  refreshAccessBadge() {
    const on = !!document.getElementById('ac-locked')?.checked, b = document.getElementById('ac-status');
    if (b) { b.textContent = on ? 'LOCKED' : 'Open'; b.className = 'a-badge ' + (on ? 'a-badge-red' : 'a-badge-gold'); }
  },
  async applyEconomicsDE() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const dept = (prompt('Department code for these Direct Entry students:', 'ECO') || '').trim().toUpperCase();
    if (!dept) return;
    const want = ['GST111','GST112','ECO103','ECO104'], norm = c => String(c).replace(/\s+/g, '').toUpperCase();
    const extra = LS.getExtraCourses(); const found = [], missing = [];
    want.forEach(w => {
      const i = extra.findIndex(c => norm(c.code) === w);
      if (i >= 0) { extra[i] = { ...extra[i], deLevel: '200L', deDepts: [...new Set([...(extra[i].deDepts || []), dept])] }; found.push(extra[i].code); }
      else missing.push(w);
    });
    if (found.length) { const r = await LS.setExtraCourses(extra); if (!r.every(Boolean)) { toast('⚠ Could not reach the server — try again.'); return; } }
    LS.logActivity(this._adminUser, `Applied Economics DE preset for ${dept}`);
    toast(found.length ? `✓ DE set for ${found.join(', ')}.` + (missing.length ? ` Not found yet: ${missing.join(', ')}.` : '') : '⚠ None of those courses exist yet — create them first, then run this again.', 6000);
  },
  async saveAccessControl() {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const locked = !!document.getElementById('ac-locked')?.checked;
    const message = (document.getElementById('ac-message')?.value || '').trim().slice(0, 200);
    if (locked && !confirm('Lock student login now?\n\nStudents currently inside will be signed out within seconds. Admin access and public forms keep working.')) return;
    const ok = await LS.setAccess({ studentLoginLocked: locked, message, updatedAt: new Date().toISOString(), updatedBy: this._adminUser || '' });
    if (!ok) { toast('⚠ Could not save — check your connection and try again.'); return; }
    LS.logActivity(this._adminUser, locked ? 'Locked student access' : 'Unlocked student access');
    this.refreshAccessBadge(); this.renderOverview();
    toast(locked ? '🔒 Student access is now LOCKED.' : '🔓 Student access is now OPEN.');
  },

  saveSettings() {
    if (this._role === 'viewer') { toast('⚠ Viewer access only.'); return; }
    const s = LS.getSettings();
    s.session   = AcademicYear.current(s.sessionEndMD);   /* kept for older app versions; the apps compute it themselves */
    s.semester  = document.getElementById('s-semester')?.value  || s.semester;
    s.examDate  = document.getElementById('s-exam-date')?.value || s.examDate;
    s.semesterView = document.getElementById('s-sem-view')?.value || 'switch';
    LS.logActivity(this._adminUser, `Settings: ${s.session} · ${s.semester}`);
    LS.setSettings(s);
    toast('✓ Settings saved. Students see exam countdown immediately.');
  },


  async clearAllIDB() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    if (!confirm('Delete ALL course content? Students will see "Coming soon" until you re-upload.')) return;
    await AdminIDB.clearAll();
    toast('✓ All course content cleared.', 4000);
    this.renderCourses();
  },


  generateRandCode() {
    /* Random 7-char alphanumeric (no O,0,I,1) + "-" + MONTH (2 digits) + MEMBER NUMBER (3+ digits).
       The member number is one running count that NEVER restarts: it is the highest member number already issued
       (or the number of students you have, whichever is higher) + 1.   e.g. A2B3XC5-11004 = created in November, student no. 4. */
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const mm = String(new Date().getMonth() + 1).padStart(2, '0');
    const users = LS.getUsers();
    let n = users.length;
    users.forEach(u => { const m = String(u.code || '').match(/-(\d{2})(\d{3,})$/); if (m) n = Math.max(n, parseInt(m[2], 10)); });
    const existing = new Set(users.map(u => u.code));
    let code, attempts = 0;
    do {
      n++;
      code = Array.from({length: 7}, () => chars[Math.floor(Math.random() * chars.length)]).join('') + '-' + mm + String(n).padStart(3, '0');
      attempts++;
    } while (existing.has(code) && attempts < 5000);
    const inp = document.getElementById('ns-code'); if (inp) inp.value = code;
    toast(`✓ Code generated: ${code}  (member no. ${n}, month ${mm})`, 4500);
  },


  /* ── ARCHIVE TAB ──
     Pure navigation UI over the exact same course data the Courses/
     Departments tabs already use (getLiveCourses()) — nothing new is
     stored here. Department > Level > Semester > course files, using
     native <details> for collapse so no extra JS state is needed. */
  renderArchive() {
    const el = document.getElementById('archive-list'); if (!el) return;
    const q = (document.getElementById('archive-search')?.value || '').toLowerCase().trim();
    const adminDepts = LS.get('oou_admin_depts_v5') || {};
    const allCourses = getLiveCourses();
    const LEVELS = ['100L','200L','300L','400L','500L'];

    /* Group: dept -> level -> semester -> [courses] */
    const tree = {};
    /* Every known department gets a folder, even with zero courses yet
       — otherwise a freshly-created department never appears here
       until its first course is added. */
    Object.keys(adminDepts).forEach(d => { if (!tree[d]) tree[d] = {}; });
    allCourses.forEach(c => {
      const depts = Array.isArray(c.dept) ? c.dept : [c.dept||''];
      const level = _codeLevel(c.code) || '100L';
      const semester = c.semester || 'First';
      depts.forEach(d => {
        if (!d) return;
        if (!tree[d]) tree[d] = {};
        if (!tree[d][level]) tree[d][level] = { First: [], Second: [] };
        tree[d][level][semester].push(c);
      });
    });

    let deptCodes = Object.keys(tree).sort((a,b)=>a.localeCompare(b));
    if (q) {
      deptCodes = deptCodes.filter(d => {
        const dname = (adminDepts[d]?.name || DEPT_NAMES[d] || d).toLowerCase();
        const matchesDept = d.toLowerCase().includes(q) || dname.includes(q);
        const matchesCourse = Object.values(tree[d]).some(sems => Object.values(sems).some(list => list.some(c => c.code.toLowerCase().includes(q) || (c.name||'').toLowerCase().includes(q))));
        return matchesDept || matchesCourse;
      });
    }

    if (!deptCodes.length) { el.innerHTML = `<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">${q?'No departments or courses match your search.':'No courses in the catalogue yet.'}</div>`; return; }

    el.innerHTML = deptCodes.map(d => {
      const dname = adminDepts[d]?.name || DEPT_NAMES[d] || d;
      const totalCourses = Object.values(tree[d]).reduce((sum,sems)=>sum+sems.First.length+sems.Second.length, 0);
      const levelsHtml = LEVELS.filter(lv => tree[d][lv]).map(lv => {
        const sems = tree[d][lv];
        const semHtml = ['First','Second'].map(sem => {
          const list = sems[sem];
          if (!list.length) return '';
          return `<details style="margin:6px 0 6px 16px">
            <summary style="cursor:pointer;font-size:0.75rem;color:var(--a-text-2);padding:4px 0">${sem} Semester <span style="color:var(--a-text-3)">(${list.length})</span></summary>
            <div style="display:flex;flex-wrap:wrap;gap:6px;padding:6px 0 6px 12px">
              ${list.sort((a,b)=>a.code.localeCompare(b.code)).map(c => `<span class="a-badge a-badge-blue" style="cursor:pointer" onclick="AdminApp.jumpToEditor('${_esc(c.code)}')" title="Open in Course Editor">${_esc(c.icon||'📚')} ${_esc(c.code)} — ${_esc(c.name||'')}</span>`).join('')}
            </div>
          </details>`;
        }).join('');
        return `<details style="margin:4px 0 4px 14px" open>
          <summary style="cursor:pointer;font-size:0.7812rem;font-weight:600;color:var(--a-text-1);padding:5px 0">${lv} <span style="color:var(--a-text-3);font-weight:400">(${sems.First.length+sems.Second.length})</span></summary>
          ${semHtml}
        </details>`;
      }).join('');
      return `<div class="a-card" style="margin-bottom:10px;padding:14px 16px">
        <details>
          <summary style="cursor:pointer;display:flex;align-items:center;gap:8px">
            <span style="font-size:0.8438rem;font-weight:700;color:var(--a-navy)">🗂️ ${_esc(d)} — ${_esc(dname)}</span>
            <span style="font-size:0.6875rem;color:var(--a-text-3);margin-left:auto">${totalCourses} course${totalCourses!==1?'s':''}</span>
          </summary>
          ${levelsHtml}
        </details>
      </div>`;
    }).join('');
  },


  renderDepartments() {
    const el = document.getElementById('dept-list'); if (!el) return;
    const q = (document.getElementById('dept-search')?.value || '').toLowerCase().trim();
    const allCourses = getLiveCourses();
    /* Build dept → codes map from course.dept arrays */
    const deptMap = {};
    allCourses.forEach(c => {
      const depts = Array.isArray(c.dept) ? c.dept : [c.dept||''];
      depts.forEach(d => {
        if (!d) return;
        if (!deptMap[d]) deptMap[d] = [];
        if (!deptMap[d].includes(c.code)) deptMap[d].push(c.code);
      });
    });
    /* Include admin-created departments even if empty */
    const adminDepts = LS.get('oou_admin_depts_v5') || {};
    Object.keys(adminDepts).forEach(d => { if (!deptMap[d]) deptMap[d] = []; });

    let entries = Object.entries(deptMap).sort((a,b)=>a[0].localeCompare(b[0]));
    if (q) {
      entries = entries.filter(([dept]) => {
        const dname = (adminDepts[dept]?.name || DEPT_NAMES[dept] || dept).toLowerCase();
        return dept.toLowerCase().includes(q) || dname.includes(q);
      });
    }
    if (!entries.length) { el.innerHTML = '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No departments match your search.</div>'; return; }

    el.innerHTML = entries.map(([dept,codes]) => {
      const dname   = adminDepts[dept]?.name || DEPT_NAMES[dept] || dept;
      const dfac    = adminDepts[dept]?.faculty || '';
      return `<div class="a-card" style="margin-bottom:12px">
        <div class="a-card-title" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
          <span class="a-badge a-badge-blue">${dept}</span>
          <span style="font-size:0.8125rem">${dname}</span>
          ${adminDepts[dept]?.degree?`<span class="a-badge a-badge-gray">${_esc(adminDepts[dept].degree)}</span>`:''}
          ${dfac?`<span style="font-size:0.6875rem;color:var(--a-text-3);font-weight:400"> — ${_esc(dfac)}${adminDepts[dept]?.department?' · '+_esc(adminDepts[dept].department):''}</span>`:''}
          <span style="font-size:0.6875rem;color:var(--a-text-3);margin-left:auto">${codes.length} courses</span>
          ${adminDepts[dept]?`<button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.editDept('${_esc(dept)}')">✏ Edit</button>`:''}
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
          ${codes.map(code => `<span class="a-badge a-badge-gray" style="cursor:pointer" onclick="AdminApp.jumpToEditor('${code}')" title="Click to edit content for ${code}">${code}</span>`).join('')}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <input class="a-inp" id="addtodept-${dept}" placeholder="Add course code" style="max-width:180px;padding:6px 10px;font-size:0.75rem" oninput="this.value=this.value.toUpperCase()">
          <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.addCourseToDept('${dept}')">+ Add</button>
        </div>
      </div>`;
    }).join('') || '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No courses in catalogue yet. Add courses via the Courses tab first.</div>';
  },

  openAddDept()  {
    const f=document.getElementById('add-dept-form'); if(f) f.style.display='block';
    this._seedFaculties();
    this.fillDeptSuggestions();
    const ad = document.getElementById('acad-suggestions');
    if (ad) ad.innerHTML = [...new Set(Object.values(LS.get('oou_admin_depts_v5')||{}).map(d=>d.department).filter(Boolean))].sort().map(x=>`<option value="${_esc(x)}">`).join('');
    const dl = document.getElementById('faculty-suggestions');
    if (dl) {
      const faculties = Object.keys(LS.get('oou_admin_faculties_v5') || {}).sort((a,b)=>a.localeCompare(b));
      dl.innerHTML = faculties.map(f => `<option value="${_esc(f)}">`).join('');
    }
  },
  /* ── Share courses between departments ── */
  _allDeptCodes() {
    const set = new Set(Object.keys(LS.get('oou_admin_depts_v5') || {}));
    getLiveCourses().forEach(c => (Array.isArray(c.dept) ? c.dept : [c.dept]).forEach(d => { if (d && d !== 'ALL') set.add(d); }));
    return [...set].sort();
  },
  openShareCourses() {
    const f = document.getElementById('share-courses-form'); if (!f) return; f.style.display = 'block';
    const names = LS.get('oou_admin_depts_v5') || {};
    const dl = document.getElementById('dept-code-suggestions');
    if (dl) dl.innerHTML = this._allDeptCodes().map(c => `<option value="${_esc(c)}">${_esc((names[c] && names[c].name) || DEPT_NAMES[c] || '')}</option>`).join('');
    f.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },
  closeShareCourses() { const f = document.getElementById('share-courses-form'); if (f) f.style.display = 'none'; },
  loadShareList() {
    const from = (document.getElementById('sh-from')?.value || '').trim().toUpperCase();
    const to   = (document.getElementById('sh-to')?.value || '').trim().toUpperCase();
    const box = document.getElementById('sh-list'); if (!box) return;
    if (!from || !to || from === to) { box.innerHTML = '<div style="color:var(--a-red);font-size:0.8125rem">Enter two different department codes.</div>'; return; }
    const list = getLiveCourses().filter(c => (Array.isArray(c.dept) ? c.dept : [c.dept]).includes(from))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    if (!list.length) { box.innerHTML = `<div style="color:var(--a-text-3);font-size:0.8125rem">${_esc(from)} has no courses yet.</div>`; return; }
    box.innerHTML = `<div style="max-height:320px;overflow:auto;border:1px solid var(--a-border);border-radius:10px;padding:6px">` + list.map(c => {
      const has = (Array.isArray(c.dept) ? c.dept : [c.dept]).includes(to);
      return `<label style="display:flex;gap:10px;align-items:center;padding:7px 8px;font-size:0.8125rem;${has ? 'opacity:.55' : ''}"><input type="checkbox" class="sh-chk" value="${_esc(c.code)}" ${has ? 'checked disabled' : ''} style="width:18px;height:18px"><b>${_esc(c.code)}</b> ${_esc(c.name || '')} ${has ? `<span class="a-badge a-badge-gray">already in ${_esc(to)}</span>` : ''}</label>`;
    }).join('') + '</div>';
  },
  shareTick(on) { document.querySelectorAll('#sh-list .sh-chk:not(:disabled)').forEach(c => { c.checked = on; }); },
  async applyShare() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const to = (document.getElementById('sh-to')?.value || '').trim().toUpperCase();
    const codes = [...document.querySelectorAll('#sh-list .sh-chk:checked:not(:disabled)')].map(c => c.value);
    if (!to || !codes.length) { toast('⚠ Tick at least one course.'); return; }
    const extras = LS.getExtraCourses(), live = getLiveCourses();
    codes.forEach(code => {
      const ex = live.find(c => c.code === code); if (!ex) return;
      const cur = Array.isArray(ex.dept) ? ex.dept : [ex.dept || ''];
      if (cur.includes(to)) return;
      const ei = extras.findIndex(c => c.code === code);
      if (ei >= 0) { const d = Array.isArray(extras[ei].dept) ? extras[ei].dept : [extras[ei].dept || '']; extras[ei].dept = [...d, to]; }
      else extras.push({ ...ex, dept: [...cur, to] });
    });
    const res = await LS.setExtraCourses(extras);
    if (!res.every(Boolean)) { toast('⚠ Some changes could not be saved — check your connection and try again.'); return; }
    LS.logActivity(this._adminUser, `Shared ${codes.length} courses with ${to}`);
    toast(`✓ ${codes.length} course${codes.length > 1 ? 's' : ''} now also available to ${to}.`);
    this.renderDepartments(); this.loadShareList();
  },
  /* ── course_content: handbook "Course Contents" text for one course (stored on the course record as courseContent) ── */
  _ccCourse() {
    const typed = _normCourseCode(document.getElementById('ed-code')?.value || '');
    if (!typed) { toast('⚠ Enter a course code first.'); return null; }
    const c = LS.getExtraCourses().find(x => _normCourseCode(x.code) === typed) || COURSES_BASE.find(x => _normCourseCode(x.code) === typed);
    if (!c) { toast(`⚠ ${typed} is not a course yet — create it first.`); return null; }
    return c;
  },
  openCourseContent() {
    const c = this._ccCourse(); if (!c) return;
    this._ccCode = c.code;
    document.getElementById('cc-title').textContent = `${c.code} — ${c.name || ''}`;
    document.getElementById('cc-text').value = c.courseContent || '';
    document.getElementById('course-content-modal').style.display = 'flex';
    if (!this._ccKeys) { this._ccKeys = true; document.addEventListener('keydown', e => {
      const m = document.getElementById('course-content-modal'); if (!m || m.style.display === 'none') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); this.ccFindToggle(true); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.saveCourseContent(); }
      else if (e.key === 'Escape') { this.closeCourseContent(); }
    }); }
  },
  ccUndo() { const t = document.getElementById('cc-text'); if (t) { t.focus(); document.execCommand('undo'); } },
  ccRedo() { const t = document.getElementById('cc-text'); if (t) { t.focus(); document.execCommand('redo'); } },
  ccFindToggle(force) {
    const bar = document.getElementById('cc-findbar'); if (!bar) return;
    const show = force === undefined ? bar.style.display === 'none' : !!force;
    bar.style.display = show ? 'flex' : 'none';
    if (show) { const f = document.getElementById('cc-find'); f?.focus(); f?.select(); } else document.getElementById('cc-text')?.focus();
  },
  ccFind(dir, fromStart) {
    const ta = document.getElementById('cc-text'), q = (document.getElementById('cc-find')?.value || '');
    const cnt = document.getElementById('cc-find-count'); if (!ta) return;
    if (!q) { if (cnt) cnt.textContent = ''; return; }
    const hay = ta.value.toLowerCase(), needle = q.toLowerCase();
    let total = 0, i = -1; while ((i = hay.indexOf(needle, i + 1)) !== -1) total++;
    if (!total) { if (cnt) cnt.textContent = 'no match'; return; }
    let pos;
    if (fromStart) pos = hay.indexOf(needle);
    else if (dir >= 0) { pos = hay.indexOf(needle, ta.selectionEnd > ta.selectionStart ? ta.selectionStart + 1 : ta.selectionStart); if (pos < 0) pos = hay.indexOf(needle); }
    else { pos = hay.lastIndexOf(needle, Math.max(0, ta.selectionStart - 1)); if (pos < 0 || pos >= ta.selectionStart) pos = hay.lastIndexOf(needle); }
    ta.focus(); ta.setSelectionRange(pos, pos + needle.length);
    const before = ta.value.slice(0, pos); ta.scrollTop = Math.max(0, (before.split('\n').length - 3) * 18);
    let k = 0, j = -1; while ((j = hay.indexOf(needle, j + 1)) !== -1 && j < pos) k++;
    if (cnt) cnt.textContent = `${k + 1} of ${total}`;
    if (fromStart) document.getElementById('cc-find')?.focus();
  },
  closeCourseContent() { const m = document.getElementById('course-content-modal'); if (m) m.style.display = 'none'; },
  async saveCourseContent(clear) {
    const code = this._ccCode; if (!code) return;
    const c = LS.getExtraCourses().find(x => x.code === code) || COURSES_BASE.find(x => x.code === code);
    if (!c) { toast('⚠ Course not found.'); return; }
    const text = clear ? '' : (document.getElementById('cc-text')?.value || '').trim();
    if (clear && !confirm(`Clear the course_content of ${code}?`)) return;
    const doc = { ...c, code }; if (text) doc.courseContent = text; else delete doc.courseContent;
    toast('Saving…', 1200);
    const ok = await CloudSync.setDoc('admin_extra_courses', code, doc);
    if (ok === false) { toast('⚠ Not saved to the cloud — check your connection.', 4500); return; }
    if (clear) document.getElementById('cc-text').value = '';
    toast(clear ? '✓ course_content cleared.' : `✓ course_content saved for ${code}.`);
  },
  closeAddDept() {
    const f=document.getElementById('add-dept-form'); if(f) f.style.display='none';
    this._editingDept = '';
    const c=document.getElementById('nd-code'); if(c) c.readOnly=false;
    const t=document.getElementById('nd-title'); if(t) t.textContent='➕ New Programme / Department';
    const sv=document.getElementById('nd-save'); if(sv) sv.textContent='✓ Create';
  },

  /* ── Programme / department form (create + edit) ──
     Keeps every extra field already stored on the record (degree, department, parent …). */
  fillDeptSuggestions() {
    const names = LS.get('oou_admin_depts_v5') || {};
    const dl = document.getElementById('dept-code-suggestions');
    if (dl) dl.innerHTML = this._allDeptCodes().map(c => `<option value="${_esc(c)}">${_esc((names[c] && names[c].name) || DEPT_NAMES[c] || '')}</option>`).join('');
  },
  _knownDeptRegistry() { return Object.keys(LS.get('oou_admin_depts_v5') || {}); },
  /* returns the unknown codes (empty list = all good, or nothing registered yet) */
  _unknownDeptCodes(codes) {
    const reg = new Set(this._knownDeptRegistry().map(c => c.toUpperCase()));
    if (!reg.size) return [];
    return [...new Set(codes)].filter(c => c && c !== 'ALL' && !reg.has(c.toUpperCase()));
  },
  editDept(code) {
    const rec = (LS.get('oou_admin_depts_v5') || {})[code]; if (!rec) return;
    this.openAddDept();
    this._editingDept = code;
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.value = v || ''; };
    set('nd-code', code); set('nd-name', rec.name); set('nd-faculty', rec.faculty); set('nd-parent', rec.parent);
    set('nd-degree', rec.degree); set('nd-acad', rec.department);
    set('nd-options', Array.isArray(rec.options) ? rec.options.join(', ') : ''); set('nd-optlevel', String(rec.optionLevel || 200));
    const c = document.getElementById('nd-code'); if (c) c.readOnly = true;
    const t = document.getElementById('nd-title'); if (t) t.textContent = '✏ Edit ' + code;
    const sv = document.getElementById('nd-save'); if (sv) sv.textContent = '✓ Save changes';
    const f = document.getElementById('add-dept-form'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  addDept() {
    if (this._role !== 'full') { toast('⚠ Full access required.'); return; }
    const editing = this._editingDept || '';
    let code      = (document.getElementById('nd-code')?.value||'').trim().toUpperCase().replace(/\s+/g,'');
    const name    = (document.getElementById('nd-name')?.value||'').trim();
    const faculty = (document.getElementById('nd-faculty')?.value||'').trim();
    const parent  = (document.getElementById('nd-parent')?.value||'').trim().toUpperCase();
    const degree  = (document.getElementById('nd-degree')?.value||'').trim();
    const acad    = (document.getElementById('nd-acad')?.value||'').trim();
    const optList = (document.getElementById('nd-options')?.value||'').split(',').map(x=>x.trim()).filter(Boolean);
    const optLvl  = parseInt(document.getElementById('nd-optlevel')?.value||'200');
    if (!code||!name) { toast('⚠ Enter department code and name.'); return; }
    if (/[,;]/.test(code)) { toast('⚠ One code only — no commas.'); return; }
    const depts = LS.get('oou_admin_depts_v5')||{};
    if (!editing && depts[code]) { toast(`⚠ ${code} already exists — use its ✏ Edit button.`); return; }
    /* Education rule: every Faculty of Education code ends in -EDU */
    if (/^faculty of education$/i.test(faculty) && !/-EDU$/.test(code) && !editing) {
      if (confirm(`Faculty of Education codes end in -EDU.\n\nOK = use ${code}-EDU\nCancel = keep ${code}`)) code = code + '-EDU';
      if (depts[code]) { toast(`⚠ ${code} already exists.`); return; }
    }
    /* Same name twice in one faculty (and same degree) would be confusing in dropdowns */
    const clash = Object.entries(depts).find(([k, v]) => k !== code && (v.faculty||'') === faculty &&
      (v.name||'').trim().toLowerCase() === name.toLowerCase() && (v.degree||'').toLowerCase() === degree.toLowerCase());
    if (clash) { toast(`⚠ ${clash[0]} is already "${name}" in this faculty${degree ? ' with the same degree' : ''}.`, 6000); return; }
    if (parent && parent !== code && !depts[parent]) toast(`ℹ "Belongs to" ${parent} is not a registered department yet.`, 5000);
    const rec = Object.assign({}, depts[code] || {}, { name, faculty });
    if (parent && parent !== code) rec.parent = parent; else delete rec.parent;
    if (degree) rec.degree = degree; else delete rec.degree;
    if (acad)   rec.department = acad; else delete rec.department;
    if (optList.length) { rec.options = [...new Set(optList)]; rec.optionLevel = optLvl; } else { delete rec.options; delete rec.optionLevel; }
    depts[code] = rec;
    LS.set('oou_admin_depts_v5', depts);
    ['nd-code','nd-name','nd-faculty','nd-parent','nd-degree','nd-acad','nd-options'].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=''; });
    this.closeAddDept();
    this.renderDepartments();
    try { this.renderFaculty(); } catch (e) {}
    LS.logActivity(this._adminUser, `${editing ? 'Edited' : 'Created'} department ${code}`);
    toast(editing ? `✓ ${code} updated.` : `✓ ${code} (${name}) created. Now add courses below.`);
  },

  addCourseToDept(dept) {
    const inp  = document.getElementById(`addtodept-${dept}`);
    const typed = (inp?.value||'').replace(/\s+/g,'').toUpperCase();
    if (!typed) { toast('⚠ Enter a course code.'); return; }
    const extras     = LS.getExtraCourses();
    const allCourses = getLiveCourses();
    const existing   = allCourses.find(c => _normCourseCode(c.code)===typed);
    const code = existing ? existing.code : typed;
    if (existing) {
      const depts = Array.isArray(existing.dept)?existing.dept:[existing.dept||''];
      if (!depts.includes(dept)) {
        const ei = extras.findIndex(c=>c.code===code);
        if (ei>=0) {
          const cur = Array.isArray(extras[ei].dept)?extras[ei].dept:[extras[ei].dept||''];
          if (!cur.includes(dept)) extras[ei].dept = [...cur,dept];
        } else {
          extras.push({...existing, dept:[...depts,dept]});
        }
        LS.setExtraCourses(extras);
      }
    } else {
      extras.push({code, name:`${code} (pending)`, icon:'📚', color:'#3B6ED4', bg:'rgba(59,110,212,0.12)', dept:[dept], weeks:12});
      LS.setExtraCourses(extras);
    }
    if (inp) inp.value='';
    this.renderDepartments();
    toast(`✓ ${code} added to ${dept}.`);
  },

  /* ── COURSE LOOKUPS ──
     Anonymous, pre-login searches — NOT tied to any student account,
     these visitors aren't users yet. Purely a signal for gaps: which
     courses/departments/faculties people are looking for that don't
     exist yet. */
  _lookupFilter: 'all',
  setLookupFilter(f) {
    this._lookupFilter = f;
    document.getElementById('lookup-filter-all')?.classList.toggle('a-btn-gold', f==='all');
    document.getElementById('lookup-filter-missing')?.classList.toggle('a-btn-gold', f==='missing');
    this.renderLookups();
  },
  renderLookups() {
    const el = document.getElementById('lookup-list'); if (!el) return;
    const q = (document.getElementById('lookup-search')?.value || '').toLowerCase().trim();
    let lookups = Object.entries(CloudSync.getAll('course_lookups')).map(([id,l]) => ({ id, ...l })).sort((a,b)=>b.ts-a.ts);

    this.updateLookupBadge();

    if (this._lookupFilter === 'missing') lookups = lookups.filter(l => !l.found);
    if (q) {
      lookups = lookups.filter(l =>
        (l.code||'').toLowerCase().includes(q) ||
        (l.dept||'').toLowerCase().includes(q) ||
        (l.faculty||'').toLowerCase().includes(q));
    }

    if (!lookups.length) { el.innerHTML = '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No lookups recorded yet.</div>'; return; }

    el.innerHTML = `
      <div style="display:flex;justify-content:flex-end;margin-bottom:8px">
        <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.clearAllLookups()">🗑️ Clear All</button>
      </div>` +
      lookups.slice(0, 150).map(l => `
      <div class="a-card" style="margin-bottom:8px;padding:12px 16px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="a-badge ${l.found?'a-badge-green':'a-badge-red'}">${l.found?'✓ Found':'✗ Not available'}</span>
        <span class="a-badge a-badge-gold">${_esc(l.code||'—')}</span>
        <span style="font-size:0.7812rem;color:var(--a-text-1)">${_esc(l.dept||'—')}</span>
        ${l.faculty ? `<span style="font-size:0.7188rem;color:var(--a-text-3)">· ${_esc(l.faculty)}</span>` : ''}
        <span style="font-size:0.6875rem;color:var(--a-text-3);margin-left:auto">${new Date(l.ts).toLocaleString()}</span>
        <button class="a-btn a-btn-red a-btn-sm" onclick="AdminApp.deleteLookup('${l.id}')">✕</button>
      </div>`).join('');
  },

  async deleteLookup(id) {
    const ok = await CloudSync.deleteDoc('course_lookups', id);
    if (!ok) { toast('⚠ Could not delete — check your connection and try again.', 3500); return; }
    toast('✓ Removed.');
    this.renderLookups();
  },

  async clearAllLookups() {
    const all = CloudSync.getAll('course_lookups') || {};
    const ids = Object.keys(all);
    if (!ids.length) return;
    if (!confirm(`Delete all ${ids.length} lookup entries? This can't be undone.`)) return;
    toast('Clearing…', 2000);
    const results = await Promise.all(ids.map(id => CloudSync.deleteDoc('course_lookups', id)));
    if (!results.every(Boolean)) { toast('⚠ Some entries could not be deleted — check your connection and try again.', 4000); }
    else toast('✓ Cleared.');
    this.renderLookups();
  },


  /* ── FACULTY TAB ──
     A Faculty groups one or more Departments. Departments already carry
     their own `faculty` field (oou_admin_depts_v5[code].faculty) — this
     tab is the CRUD surface for faculties themselves and for assigning
     departments in/out of them. Nothing here touches course content. */

  /* Seed the full OOU faculty structure once. Safe to call every render —
     it's a no-op once oou_admin_faculties_v5 exists, and it never
     overwrites a faculty an admin has already set on a department. */
  _seedFaculties() {
    if (LS.get('oou_admin_faculties_v5')) return;
    const depts      = LS.get('oou_admin_depts_v5') || {};
    const faculties  = {};
    Object.entries(OOU_FACULTY_SEED).forEach(([facName, entries]) => {
      faculties[facName] = true;
      entries.forEach(entry => {
        const [code, name] = entry.split(':');
        if (!depts[code])            depts[code] = { name, faculty: facName };
        else if (!depts[code].faculty) depts[code].faculty = facName;
      });
    });
    LS.set('oou_admin_faculties_v5', faculties);
    LS.set('oou_admin_depts_v5', depts);
  },

  renderFaculty() {
    this._seedFaculties();
    const el = document.getElementById('fac-list'); if (!el) return;
    const q = (document.getElementById('faculty-search')?.value || '').toLowerCase().trim();

    const allCourses     = getLiveCourses();
    const adminDepts     = LS.get('oou_admin_depts_v5') || {};
    const facultyRegistry = LS.get('oou_admin_faculties_v5') || {};

    /* Course count per department code */
    const courseCount = {};
    allCourses.forEach(c => {
      const depts = Array.isArray(c.dept) ? c.dept : [c.dept||''];
      depts.forEach(d => { if (!d) return; courseCount[d] = (courseCount[d]||0) + 1; });
    });

    /* Every department code we know about, from either source */
    const allCodes = new Set([...Object.keys(adminDepts), ...Object.keys(courseCount)]);

    const facGroups  = {};   // facultyName -> [{code,name,count}]
    const unassigned = [];   // depts with no faculty at all
    allCodes.forEach(code => {
      if (!code) return;
      const rec     = adminDepts[code] || {};
      const faculty = rec.faculty || LEGACY_DEPT_FACULTY[code] || '';
      const name    = rec.name || DEPT_NAMES[code] || code;
      const entry   = { code, name, count: courseCount[code]||0, degree: rec.degree||'', acad: rec.department||'' };
      if (faculty) { (facGroups[faculty] = facGroups[faculty] || []).push(entry); }
      else unassigned.push(entry);
    });
    /* Include faculties with zero departments so far */
    Object.keys(facultyRegistry).forEach(f => { if (!facGroups[f]) facGroups[f] = []; });

    let facNames = Object.keys(facGroups).sort((a,b)=>a.localeCompare(b));
    if (q) {
      facNames = facNames.filter(fac =>
        fac.toLowerCase().includes(q) ||
        (facGroups[fac]||[]).some(d => d.code.toLowerCase().includes(q) || d.name.toLowerCase().includes(q)));
    }

    const cards = facNames.map(fac => {
      const depts = (facGroups[fac]||[]).slice().sort((a,b)=>(a.acad||'').localeCompare(b.acad||'') || a.code.localeCompare(b.code));
      let _lastAcad = null;
      const deptOptions = unassigned
        .slice().sort((a,b)=>a.code.localeCompare(b.code))
        .map(d => `<option value="${_esc(d.code)}">${_esc(d.code)} — ${_esc(d.name)}</option>`).join('');
      return `<div class="a-card" style="margin-bottom:12px">
        <div class="a-card-title" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
          <span style="font-size:0.875rem;font-weight:600;display:inline-flex;align-items:center;gap:6px">🏢 ${_esc(fac)}</span>
          <span style="font-size:0.6875rem;color:var(--a-text-3)">${depts.length} department${depts.length===1?'':'s'}</span>
          <div style="margin-left:auto;display:flex;gap:6px">
            <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.renameFaculty('${_esc(fac)}')">✏ Rename</button>
            <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.deleteFaculty('${_esc(fac)}')">🗑 Delete</button>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px">
          ${depts.length ? depts.map(d => { const hdr = (d.acad && d.acad !== _lastAcad) ? `<div style="flex-basis:100%;font-size:0.6875rem;font-weight:600;color:var(--a-text-3);margin-top:6px">${_esc(d.acad)}</div>` : ''; _lastAcad = d.acad || _lastAcad; return hdr + `
            <span class="a-badge a-badge-blue" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer" onclick="AdminApp.viewDeptCourses('${_esc(d.code)}')" title="View/edit courses in ${_esc(d.code)}">
              ${_esc(d.code)} · ${_esc(d.name)}${d.degree ? ' · ' + _esc(d.degree) : ''} (${d.count})
              <span title="Remove from faculty" style="opacity:.7" onclick="event.stopPropagation();AdminApp.removeDeptFromFaculty('${_esc(d.code)}')">✕</span>
            </span>`; }).join('') : '<span style="font-size:0.75rem;color:var(--a-text-3)">No departments assigned yet.</span>'}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <select class="a-inp" id="assign-dept-${_esc(fac)}" style="max-width:220px;padding:6px 10px;font-size:0.75rem" ${deptOptions?'':'disabled'}>
            <option value="">${deptOptions ? 'Assign existing department…' : 'No unassigned departments'}</option>
            ${deptOptions}
          </select>
          <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.assignDeptToFaculty('${_esc(fac)}')">→ Assign</button>
          <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.addDeptToFaculty('${_esc(fac)}')">➕ New Department</button>
        </div>
      </div>`;
    }).join('');

    const unassignedCard = unassigned.length ? `<div class="a-card" style="margin-bottom:12px;border-color:var(--a-text-3)">
        <div class="a-card-title" style="margin-bottom:8px">⚠️ Unassigned Departments</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${unassigned.sort((a,b)=>a.code.localeCompare(b.code)).map(d=>`<span class="a-badge a-badge-gray">${_esc(d.code)} · ${_esc(d.name)} (${d.count})</span>`).join('')}
        </div>
        <div style="font-size:0.75rem;color:var(--a-text-3);margin-top:8px">Use the "Assign existing department" dropdown on any faculty card above to place these.</div>
      </div>` : '';

    el.innerHTML = (cards + unassignedCard) || (q
      ? '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No faculties match your search.</div>'
      : '<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">No faculties yet. Click "New Faculty" to create one.</div>');
  },

  openAddFaculty()  { const f=document.getElementById('add-faculty-form'); if(f) f.style.display='block'; },
  closeAddFaculty() { const f=document.getElementById('add-faculty-form'); if(f) f.style.display='none'; },

  addFaculty() {
    const name = (document.getElementById('nf-name')?.value||'').trim();
    if (!name) { toast('⚠ Enter a faculty name.'); return; }
    const faculties = LS.get('oou_admin_faculties_v5') || {};
    if (faculties[name]) { toast('⚠ That faculty already exists.'); return; }
    faculties[name] = true;
    LS.set('oou_admin_faculties_v5', faculties);
    const e = document.getElementById('nf-name'); if (e) e.value='';
    this.closeAddFaculty();
    this.renderFaculty();
    LS.logActivity(this._adminUser, `Created faculty ${name}`);
    toast(`✓ Faculty "${name}" created.`);
  },

  renameFaculty(oldName) {
    const newName = (prompt('Rename faculty:', oldName) || '').trim();
    if (!newName || newName === oldName) return;
    const faculties = LS.get('oou_admin_faculties_v5') || {};
    delete faculties[oldName];
    faculties[newName] = true;
    LS.set('oou_admin_faculties_v5', faculties);
    /* Re-point every department that belonged to the old name */
    const depts = LS.get('oou_admin_depts_v5') || {};
    Object.keys(depts).forEach(code => { if (depts[code].faculty === oldName) depts[code].faculty = newName; });
    LS.set('oou_admin_depts_v5', depts);
    this.renderFaculty();
    LS.logActivity(this._adminUser, `Renamed faculty ${oldName} -> ${newName}`);
    toast(`✓ Renamed to "${newName}".`);
  },

  deleteFaculty(name) {
    if (!confirm(`Delete "${name}"? Its departments will become unassigned (their courses are unaffected).`)) return;
    const faculties = LS.get('oou_admin_faculties_v5') || {};
    delete faculties[name];
    LS.set('oou_admin_faculties_v5', faculties);
    const depts = LS.get('oou_admin_depts_v5') || {};
    Object.keys(depts).forEach(code => { if (depts[code].faculty === name) depts[code].faculty = ''; });
    LS.set('oou_admin_depts_v5', depts);
    this.renderFaculty();
    LS.logActivity(this._adminUser, `Deleted faculty ${name}`);
    toast(`✓ Faculty "${name}" deleted.`);
  },

  assignDeptToFaculty(fac) {
    const sel  = document.getElementById(`assign-dept-${fac}`);
    const code = sel?.value || '';
    if (!code) { toast('⚠ Choose a department to assign.'); return; }
    const depts = LS.get('oou_admin_depts_v5') || {};
    if (!depts[code]) depts[code] = { name: DEPT_NAMES[code] || code, faculty: '' };
    depts[code].faculty = fac;
    LS.set('oou_admin_depts_v5', depts);
    this.renderFaculty();
    LS.logActivity(this._adminUser, `Assigned ${code} to ${fac}`);
    toast(`✓ ${code} assigned to ${fac}.`);
  },

  removeDeptFromFaculty(code) {
    const depts = LS.get('oou_admin_depts_v5') || {};
    if (!depts[code]) return;
    depts[code].faculty = '';
    LS.set('oou_admin_depts_v5', depts);
    this.renderFaculty();
    toast(`✓ ${code} unassigned.`);
  },

  addDeptToFaculty(fac) {
    const code = ((prompt('New department code (e.g. PSC):','')||'').trim()).toUpperCase();
    if (!code) return;
    const name = (prompt('Department name:','')||'').trim();
    if (!name) { toast('⚠ Department name is required.'); return; }
    const depts = LS.get('oou_admin_depts_v5') || {};
    if (depts[code]) { toast(`⚠ Department "${code}" already exists.`); return; }
    depts[code] = { name, faculty: fac };
    LS.set('oou_admin_depts_v5', depts);
    this.renderFaculty();
    LS.logActivity(this._adminUser, `Added department ${code} to ${fac}`);
    toast(`✓ Department "${code}" (${name}) added to ${fac}.`);
  },

  /* ── EXPORT / RESTORE ──
     One organized file: a "_manifest" summary on top, then every table under
     "collections". Format version 2 — the same shape works for any future
     migration (each table is { id: record, ... }). */
  _download(text, name, type) {
    const blob = new Blob([text], { type }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  },
  _stamp() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; },
  async exportData() {
    toast('⏳ Collecting everything from the server…');
    const collections = {}, counts = {}; let docs = 0, failed = [];
    for (const name of CloudSync.COLLECTIONS) {
      try { collections[name] = (await CloudSync.fetchCollection(name)) || {}; }
      catch (e) { console.error('[Export]', name, e); collections[name] = (CloudSync.getAll(name)) || {}; failed.push(name); }
      counts[name] = Object.keys(collections[name]).length; docs += counts[name];
    }
    const data = {
      _manifest: {
        app: 'OOU StudyPro', format: 'oou-studypro-export', formatVersion: 2, appVersion: A.version,
        exportedAt: new Date().toISOString(), exportedBy: this._adminUser || '', backend: CloudSync.backendName(),
        tableCount: CloudSync.COLLECTIONS.length, recordCount: docs, recordsPerTable: counts,
        tablesReadFromCacheOnly: failed,
        howToRead: 'collections.<table>.<id> = the record. Each table is a plain { id: record } map, so it can be loaded into any database. Use "Restore from Export" in Settings to load it back here.',
      },
      collections,
    };
    this._download(JSON.stringify(data, null, 2), `oou-studypro-export_${this._stamp()}.json`, 'application/json');
    LS.logActivity(this._adminUser, `Exported all data (${docs} records)`);
    toast(`✓ Export downloaded — ${docs} records in ${CloudSync.COLLECTIONS.length} tables.` + (failed.length ? ' ⚠ Some tables came from cache.' : ''));
  },
  exportStudentsCsv() {
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const rows = [['code','name','dept','level','entry','track','expiry','maxDevices','devicesUsed','status']];
    LS.getUsers().forEach(u => {
      const st = LS.isBlacklisted(u.code) ? 'suspended' : (u.expiry && new Date(u.expiry) < new Date() ? 'expired' : 'active');
      rows.push([u.code, u.name || '', u.dept || '', u.level || '', u.entry === 'DE' ? 'DE' : 'UTME', u.track === 'EDU' ? 'EDU' : 'MAIN', (u.expiry || '').slice(0, 10), u.maxDevices || 1, LS.deviceCount(u.code), st]);
    });
    this._download('\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'), `oou-students_${this._stamp()}.csv`, 'text/csv');
    toast(`✓ ${rows.length - 1} students exported.`);
  },
  async importData(input) {
    const file = input?.files?.[0]; if (input) input.value = '';
    if (!file) return;
    if (this._role !== 'full') { toast('⚠ Only a full admin can restore data.'); return; }
    let data; try { data = JSON.parse(await file.text()); } catch { toast('⚠ That file is not a valid export.'); return; }
    if (data?._manifest?.format !== 'oou-studypro-export' || !data.collections) { toast('⚠ Not an OOU StudyPro export (format 2) file.'); return; }
    const m = data._manifest;
    if (!confirm(`Restore ${m.recordCount} records from the export made ${m.exportedAt}?\n\nRecords with the same ID are overwritten. Nothing is deleted.`)) return;
    let ok = 0, bad = 0;
    for (const [name, docs] of Object.entries(data.collections)) {
      if (!CloudSync.COLLECTIONS.includes(name)) continue;
      for (const [id, rec] of Object.entries(docs || {})) { (await CloudSync.setDoc(name, id, rec)) ? ok++ : bad++; }
    }
    LS.logActivity(this._adminUser, `Restored export (${ok} records)`);
    toast(`✓ Restored ${ok} records.` + (bad ? ` ⚠ ${bad} failed.` : ''));
    this.goTab(this._activeTab || 'overview');
  },

  /* ── SUBMISSIONS TAB (student "missing course/notes" uploads) ──
     Students submit via the portal (before or after login); records
     land here in localStorage — approach 1 from our discussion: no
     external service, just a dashboard you check with a badge count. */
  renderSubmissions() {
    const el = document.getElementById('submission-list'); if (!el) return;
    const q = (document.getElementById('submission-search')?.value || '').toLowerCase().trim();
    let subs = (LS.get('oou_submissions_v1') || []).slice().sort((a,b) => b.ts - a.ts);
    this.updateSubmissionBadge();

    if (q) {
      subs = subs.filter(s =>
        (s.code||'').toLowerCase().includes(q) ||
        (s.name||'').toLowerCase().includes(q) ||
        (s.dept||'').toLowerCase().includes(q) ||
        (s.faculty||'').toLowerCase().includes(q) ||
        (s.details||'').toLowerCase().includes(q));
    }
    if (!el) return;
    if (!subs.length) { el.innerHTML = `<div style="color:var(--a-text-3);font-size:0.8125rem;padding:20px">${q ? 'No submissions match your search.' : 'No submissions yet. This fills up automatically when a student uses the "Submit missing course/notes" form on the portal.'}</div>`; return; }

    el.innerHTML = subs.map(s => {
      if (this._editingSubId === s.id) {
        return `<div class="a-card" style="margin-bottom:12px;border-color:var(--a-gold-bdr)">
          <div class="a-card-title" style="flex-wrap:wrap;gap:6px">
            <span class="a-badge a-badge-gold">${_esc(s.code||'No code')}</span>
            <span style="font-size:0.8125rem;font-weight:600">${_esc(s.name||'Unnamed student')}</span>
          </div>
          <div class="a-form-row" style="margin-bottom:8px">
            <input class="a-inp" id="sub-edit-dept-${s.id}" value="${_esc(s.dept||'')}" placeholder="Department" style="flex:1">
            <input class="a-inp" id="sub-edit-faculty-${s.id}" value="${_esc(s.faculty||'')}" placeholder="Faculty (optional)" style="flex:1">
          </div>
          <textarea class="bug-textarea" id="sub-edit-details-${s.id}" rows="4" style="width:100%;margin-bottom:10px">${_esc(s.details||'')}</textarea>
          <div style="display:flex;gap:8px">
            <button class="a-btn a-btn-gold a-btn-sm" onclick="AdminApp.saveSubmissionEdit('${s.id}')">💾 Save</button>
            <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.cancelSubmissionEdit()">Cancel</button>
          </div>
        </div>`;
      }
      return `
      <div class="a-card" style="margin-bottom:12px;${s.status==='done'?'opacity:.6':''}">
        <div class="a-card-title" style="flex-wrap:wrap;gap:6px">
          <span class="a-badge a-badge-gold">${_esc(s.code||'No code')}</span>
          <span style="font-size:0.8125rem;font-weight:600">${_esc(s.name||'Unnamed student')}</span>
          <span style="font-size:0.6875rem;color:var(--a-text-3);margin-left:auto">${new Date(s.ts).toLocaleString()}</span>
        </div>
        <div style="font-size:0.75rem;color:var(--a-text-2);margin-bottom:8px">
          <span class="a-badge a-badge-blue">${_esc(s.dept||'—')}</span>
          ${s.faculty ? `<span class="a-badge a-badge-gray">${_esc(s.faculty)}</span>` : ''}
        </div>
        <div style="font-size:0.8125rem;color:var(--a-text-1);white-space:pre-wrap;margin-bottom:10px">${_esc(s.details||'')}</div>
        ${s.fileURL ? (
          s.fileType && s.fileType.startsWith('image/')
            ? `<div style="margin-bottom:10px"><img src="${s.fileURL}" alt="attachment" style="max-width:180px;max-height:180px;border-radius:8px;border:1px solid var(--a-border);cursor:pointer" onclick="window.open('${s.fileURL}','_blank')"></div>`
            : `<button class="a-btn a-btn-outline a-btn-sm" style="margin-bottom:10px" onclick="AdminApp.downloadSubmissionPdf('${s.id}')">📎 Open attached file — ${_esc(s.fileName||'notes.pdf')}</button>`
        ) : ''}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${s.status==='done'
            ? '<span class="a-badge a-badge-green">✓ Added</span>'
            : `<button class="a-btn a-btn-green a-btn-sm" onclick="AdminApp.markSubmissionDone('${s.id}')">✓ Mark as Added</button>`}
          <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.editSubmission('${s.id}')">✏️ Edit</button>
          <button class="a-btn a-btn-outline a-btn-sm" onclick="AdminApp.deleteSubmission('${s.id}')">🗑 Delete</button>
        </div>
      </div>`;
    }).join('');
  },

  editSubmission(id) { this._editingSubId = id; this.renderSubmissions(); },
  cancelSubmissionEdit() { this._editingSubId = null; this.renderSubmissions(); },

  saveSubmissionEdit(id) {
    const subs = LS.get('oou_submissions_v1') || [];
    const i = subs.findIndex(s => s.id === id);
    if (i < 0) return;
    subs[i].dept    = (document.getElementById(`sub-edit-dept-${id}`)?.value || '').trim();
    subs[i].faculty = (document.getElementById(`sub-edit-faculty-${id}`)?.value || '').trim();
    subs[i].details = (document.getElementById(`sub-edit-details-${id}`)?.value || '').trim();
    LS.set('oou_submissions_v1', subs);
    this._editingSubId = null;
    this.renderSubmissions();
    toast('✓ Submission updated.');
  },

  downloadSubmissionPdf(id) {
    const subs = LS.get('oou_submissions_v1') || [];
    const s = subs.find(x => x.id === id);
    if (!s || !s.fileURL) return;
    window.open(s.fileURL, '_blank', 'noopener,noreferrer');
  },

  markSubmissionDone(id) {
    const subs = LS.get('oou_submissions_v1') || [];
    const i = subs.findIndex(s => s.id === id);
    if (i >= 0) { subs[i].status = 'done'; LS.set('oou_submissions_v1', subs); }
    this.renderSubmissions();
    toast('✓ Marked as added.');
  },

  deleteSubmission(id) {
    if (!confirm('Delete this submission?')) return;
    const subs = (LS.get('oou_submissions_v1') || []).filter(s => s.id !== id);
    LS.set('oou_submissions_v1', subs);
    this.renderSubmissions();
    toast('✓ Deleted.');
  },
};

/* ═══════════════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════════════ */
function _set(id, val) { const e = document.getElementById(id); if (e) e.textContent = val; }
function _esc(s) { if (typeof s !== 'string') return String(s || ''); return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

/* ═══════════════════════════════════════════════════
   BOOT
═══════════════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', async () => {
  AdminTheme.init();
  CloudSync.init();

  /* There is no separate admin login page. Admins sign in on the normal login page
     (index.html) with e-mail + password, checked by Supabase, and arrive here already
     signed in. Anyone who is not a signed-in admin is sent back to that page. */
  const info = await CloudSync.restoreAdmin();
  if (!info) { location.replace('index.html'); return; }
  AdminApp._role = info.role; AdminApp._adminUser = info.name;
  try { localStorage.setItem(A.LS.SESSION, JSON.stringify({ role: info.role, user: info.name, ts: Date.now(), lastActivity: Date.now() })); } catch {}

  /* Staged loading: only what the first screen (Overview) needs blocks drawing. Submissions
     and lookups load in the background in parallel and update their sidebar badges when they
     arrive. (v2.9.4: all tables now load before the dashboard opens.) */
  /* v2.9.3: everything the dashboard needs downloads BEFORE it opens (one parallel batch), behind the loading screen — no tab waits on anything afterwards. */
  AdminApp._dataReady = Promise.all([
    CloudSync.watch('students'),
    CloudSync.watch('admin_extra_courses'),
    CloudSync.watch('course_overrides'),
    CloudSync.watch('departments'),
    CloudSync.watch('faculties'),
    CloudSync.watch('meta'),
    CloudSync.watch('submissions'),
    CloudSync.watch('course_lookups'),
  ]).catch(() => {}).then(() => { try { AdminApp.updateSubmissionBadge(); AdminApp.updateLookupBadge(); } catch (e) {} AdminApp._refreshActivity(true); });
  setInterval(() => { if (document.visibilityState === 'visible') AdminApp._refreshActivity(true); }, 180000);
  if (typeof DeviceRequestsAdmin !== 'undefined') DeviceRequestsAdmin.start();
  if (typeof ChatAdmin !== 'undefined') ChatAdmin.start();
  if (typeof CommandCenter !== 'undefined') CommandCenter.render();
  AdminIDB.contentKeys().catch(() => {});   /* warms the "has content" cache for the Courses tab; does not hold the dashboard back */

  /* Live re-render whenever ANY other device changes shared data —
     this is the actual "instant sync" part. Kept intentionally simple:
     re-render whichever tab is currently open rather than trying to
     patch individual DOM nodes. */
  /* v2.9.3: this used to redraw the open tab on EVERY change event (and re-initialise the Content Editor). Now it is debounced (500 ms),
     limited to the tabs that actually show that table, never touches the editor, and waits while you are typing in a field. */
  const LIVE_TABS = {
    students:            ['overview','students'],
    departments:         ['overview','students','departments','faculty','courses'],
    faculties:           ['overview','departments','faculty'],
    submissions:         ['overview','submissions'],
    course_lookups:      ['overview','lookups'],
    admin_extra_courses: ['overview','courses','departments','faculty'],
    course_overrides:    [],
  };
  let liveTimer = null, liveTables = new Set();
  const liveFlush = () => {
    liveTimer = null;
    if (document.getElementById('a-app')?.style.display === 'none') { liveTables.clear(); return; }
    const tab = AdminApp._activeTab || 'overview';
    const hit = [...liveTables].some(t => (LIVE_TABS[t] || []).includes(tab));
    if (!hit || tab === 'editor') { liveTables.clear(); return; }
    const ae = document.activeElement, box = document.getElementById('tab-' + tab);
    if (ae && box && box.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) { liveTimer = setTimeout(liveFlush, 2500); return; }   /* still typing — try again shortly */
    liveTables.clear();
    AdminApp.goTab(tab);
  };
  const liveRerender = name => () => { liveTables.add(name); if (!liveTimer) liveTimer = setTimeout(liveFlush, 500); };
  CloudSync.watch('students', liveRerender('students'));
  CloudSync.watch('departments', liveRerender('departments'));
  CloudSync.watch('faculties', liveRerender('faculties'));
  CloudSync.watch('submissions', () => { AdminApp.updateSubmissionBadge(); liveRerender('submissions')(); });
  CloudSync.watch('course_lookups', () => { AdminApp.updateLookupBadge(); liveRerender('course_lookups')(); });
  CloudSync.watch('admin_extra_courses', liveRerender('admin_extra_courses'));
  CloudSync.watch('course_overrides', liveRerender('course_overrides'));

  /* Sidebar nav */
  document.querySelectorAll('.a-nav-item[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => AdminApp.goTab(btn.dataset.tab));
  });

  /* Mobile hamburger */
  document.getElementById('a-ham-btn')?.addEventListener('click', () => AdminApp.toggleSidebar());
  document.getElementById('a-sidebar-overlay')?.addEventListener('click', () => AdminApp._closeSidebar());


  /* Editor window buttons, Windows style: minimize / maximize-restore / close.
     Close only hides the editor; "Load Existing" always brings it back (see editorLoad). */
  document.querySelectorAll('.vsc-wb').forEach(btn => {
    btn.addEventListener('click', () => {
      const wrap = document.querySelector('.vsc-editor-wrap');
      if (!wrap) return;
      const act = btn.dataset.act;
      const maxBtn = wrap.querySelector('[data-act="max"]');
      if (act === 'close') { wrap.style.display = 'none'; wrap.classList.remove('maximized'); if (maxBtn) { maxBtn.innerHTML = '&#9744;'; maxBtn.title = 'Maximize'; } }
      else if (act === 'min') { wrap.classList.toggle('minimized'); wrap.classList.remove('maximized'); if (maxBtn) { maxBtn.innerHTML = '&#9744;'; maxBtn.title = 'Maximize'; } }
      else if (act === 'max') {
        wrap.classList.remove('minimized');
        const on = wrap.classList.toggle('maximized');
        btn.innerHTML = on ? '&#10064;' : '&#9744;'; btn.title = on ? 'Restore' : 'Maximize';
        if (on) wrap.scrollIntoView({behavior:'smooth'});
      }
    });
  });

  AdminApp._showApp();
});
