'use strict';
/* ═══════════════════════════════════════════════════════════════════════
   OOU STUDY PRO — app.js v2.1.2
   ARCHITECTURE CHANGES v2.1.2:
     • GAS backend REMOVED entirely — full demo/access-code mode
     • demoMode: true permanently — all auth is local
     • Admin login is a DIRECT route on the login screen (no student login needed)
     • Admin session persists in sessionStorage — survives refresh
     • Course content stored in IndexedDB (not localStorage) — no quota crashes
     • Admin manages ALL courses: add, edit, delete, assign departments
     • data/ fallback REMOVED — admin is the single source of truth
     • All 16 audit issues fixed
═══════════════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   1. CONFIG
═══════════════════════════════════════════════════════ */
const Config = {
  version:           '5.3',
  /* GAS removed. All auth is local access-code based. */
  quizTime:          20 * 60,
  questionsPerRound: 20,
  warnAt:            5 * 60,
  dangerAt:          60,
  calcHistoryMax:    5,
  cacheVersion:      'v5',

  /* AI model + keys now live in ai-config.js (no proxy any more). */
  geminiModel: (window.AI_CONFIG && window.AI_CONFIG.model) || 'gemini-flash-latest',

  /* AI Study Assistant — tiers & session storage limits.
     Priority when checking the daily limit: Plus (if aiPlanExpiresAt
     is still in the future) > Badge Holder (if any badge earned) >
     Free. This is ONE shared daily counter across the one-shot
     summarizer path AND the persistent chat — same as before, just
     with a 3rd, higher tier added on top of the existing 1/3 split. */
  /* AI Study Assistant — tiers & session storage limits.
     Priority when checking the daily limit: Exam Pass (if active) >
     Plus (if active) > Badge Holder (if any badge earned) > Free.
     This is ONE shared daily counter across the one-shot summarizer
     path AND the persistent chat — same as before, just with more
     tiers layered on top of the original 1/3 split. */
  aiTiers: { free: 1, badge: 3, plus: 10, exampass: Infinity },
  aiPlusDurationDays: 30,
  aiPlusPriceLabel: '₦2,500/month',
  aiExamPass: {
    durationDays: 7,
    priceLabel: '₦4,500',
    originalPriceLabel: '₦8,000',
  },
  /* Saved chat sessions — kept small deliberately: the database caps a
     single document at ~1MB, and every student's entire session list
     lives in ONE doc (see StudyChat._persist), so both of these exist
     to keep that doc comfortably under the ceiling even with several
     image attachments saved inside it. */
  aiMaxSessions: 40,
  aiMaxAttachmentBytes: 900 * 1024,   // ~900KB raw file, before base64 (~+33%)
  aiMaxSessionDocBytes: 900 * 1024,   // safety margin under Supabase's 1MB/doc cap

  /* Bug report handler WhatsApp */
  bugReportWA: '2347054543599',
  /* WhatsApp community group */
  waGroup: 'https://chat.whatsapp.com/DEt7nFVhLodCBzK5mYOh5N',

  payment: {
    bank: 'Zenith Bank',
    acct: '2432929126',
    name: 'MUJAID OGUNDELE',
    wa:   '2349016898444',
  },

  /* Access codes — admin manages these via dashboard.
     Each entry: { code, name, level, dept, expiry, plan }
     Seeded with demo codes so app works immediately out of the box. */
  defaultUsers: [], /* clean slate — admin creates every access code from the dashboard, nothing pre-seeded */

  /* ══════════════════════════════════════════════════════
     MASTER COURSE CATALOGUE — base config.
     Admin can extend this live via the dashboard.
     Shared/borrowed courses are intentional.
     Blank CRD names are pending outlines from students.
  ══════════════════════════════════════════════════════ */
  courses: [], /* clean slate — every course is created fresh via the Admin Dashboard, nothing pre-seeded */

  deptCourses: {}, /* clean slate — a department's course list is now derived live from each course's own .dept tags in Dashboard.renderGrid(), not this table */

  deptFaculty: {}, /* clean slate — faculty name now comes live from the departments collection, not this table */

  deptName: {}, /* clean slate — department name now comes live from the departments collection, not this table */
};

/* Department name/faculty — read live from the departments collection
   (admin.js writes these) instead of a hardcoded table. Falls back to
   just the code itself if that department hasn't been set up yet. */
function _deptInfo(dept) {
  const d = CloudSync.getDoc('departments', dept) || {};
  return { name: d.name || dept, faculty: d.faculty || '', parent: d.parent || '' };
}

/* A "department" in this app is whatever a student is registered under. A programme such as
   Economics Education can have a PARENT department (Arts and Social Sciences Education):
   courses listed under the parent are seen by every programme under it, courses listed under
   the programme code only by that programme, and ONE course (e.g. ECO 201) can list both
   Economics and Economics Education so both groups see the same notes and questions. */
/* Field / option visibility: a course tagged "DEPT|Option" is shown only to students of DEPT who chose that option.
   Courses with no tag for the student's department are common to everyone. */
function _optOk(c, u) {
  const tags = c && Array.isArray(c.opt) ? c.opt : [];
  if (!tags.length || !u) return true;
  const d = String(u.dept || '').toUpperCase();
  const mine = tags.map(String).filter(t => t.toUpperCase().startsWith(d + '|'));
  if (!mine.length) return true;
  if (!u.option) return false;
  const o = String(u.option).trim().toLowerCase();
  return mine.some(t => t.slice(d.length + 1).trim().toLowerCase() === o);
}
function _deptKeys(dept) { const p = _deptInfo(dept).parent; return p && p !== dept ? [dept, p] : [dept]; }
function _courseForDept(c, dept) {
  const u = (App.state && App.state.user) || {};
  const keys = _deptKeys(dept);
  const list = Array.isArray(c.dept) ? c.dept : [c.dept];
  if (!list.some(d => keys.includes(d))) return false;
  /* Education students (e.g. Economics Education) stay in their MAIN department (Economics) and
     simply also see a few education-only courses; main students never see those. */
  const tr = u.track === 'EDU' ? 'EDU' : 'MAIN';
  if (!_optOk(c, u)) return false;
  if (c.audience === 'EDU' && tr !== 'EDU') return false;
  if (c.audience === 'MAIN' && tr === 'EDU') return false;
  /* Direct Entry students skip 100L — unless the course was moved to their level for their department. */
  if (u.entry === 'DE' && dept === u.dept && _codeLevel(c.code) === '100L' && _courseLevelFor(c, u) === '100L') return false;
  return true;
}

/* level from course code first digit — also used in admin templates */
function _codeLevel(code) {
  /* The level is the first digit of the 3-digit number at the END of the code, so all of these work:
     GST111 · ECO 201 · OOU-ECO 261 · OOU-ASS 371 · EDU 400 */
  const m = String(code || '').match(/(\d)\d{2}\D*$/);
  if (!m) return '100L';
  const d = parseInt(m[1], 10);
  return (d >= 1 && d <= 5) ? d + '00L' : '100L';
}

/* ═══════════════════════════════════════════════════════
   2. IDB — IndexedDB wrapper for large course content
   Replaces localStorage for course JSON — no quota issues
═══════════════════════════════════════════════════════ */
const IDB = {
  /* Course content is loaded ONE COURSE AT A TIME and saved on the device, so a course that has
     been opened (or pre-loaded in the background) keeps working with no internet at all. */
  async open() { return true; },
  async get(code) {
    const [base, tb, qb] = await Promise.all([
      CloudSync.getDocAsync('course_content', code),
      CloudSync.getDocAsync('course_textbook', code),
      CloudSync.getDocAsync('course_qbank', code),
    ]);
    if (!base) return null;
    return { ...base, textbook: (tb && tb.textbook) || [], qbank: (qb && qb.qbank) || [] };
  },
  async set(code, data) {
    const { textbook, qbank, ...rest } = data;
    const results = await Promise.all([
      CloudSync.setDoc('course_content', code, { code, ...rest }),
      CloudSync.setDoc('course_textbook', code, { code, textbook: textbook || [] }),
      CloudSync.setDoc('course_qbank', code, { code, qbank: qbank || [] }),
    ]);
    return results.every(Boolean);
  },
  async del(code) {
    const results = await Promise.all([
      CloudSync.deleteDoc('course_content', code),
      CloudSync.deleteDoc('course_textbook', code),
      CloudSync.deleteDoc('course_qbank', code),
    ]);
    return results.every(Boolean);
  },
  async allKeys() { return CloudSync.listIds('course_content'); },
  async clearAll() {
    const keys = await this.allKeys();
    await Promise.all(keys.flatMap(k => [
      CloudSync.deleteDoc('course_content', k),
      CloudSync.deleteDoc('course_textbook', k),
      CloudSync.deleteDoc('course_qbank', k),
    ]));
    return true;
  },
};

/* ═══════════════════════════════════════════════════════
   3. DATA LOADER
   Priority: IDB admin content ONLY.
   No data/ fallback. Admin is the single source of truth.
   Skeleton shown if content not yet uploaded.
═══════════════════════════════════════════════════════ */
const DataLoader = {
  _mem: {},

  async load(code) {
    if (this._mem[code]) return this._mem[code];
    const stored = await IDB.get(code);
    if (stored && stored.metadata) {
      this._mem[code] = stored;
      return stored;
    }
    /* No content yet — return skeleton with friendly message */
    const skel = this._skeleton(code);
    this._mem[code] = skel;
    return skel;
  },

  _skeleton(code) {
    const crs = AdminPanel.getLiveCourses().find(c => c.code === code) || {};
    return {
      metadata: { code, title: crs.name || code, level: _codeLevel(code), description: 'Content not yet uploaded. Check back soon.' },
      notes: [], textbook: [], qbank: []
    };
  },

  invalidate(code) {
    delete this._mem[code];
  },

  async saveToIDB(code, data) {
    this.invalidate(code);
    return IDB.set(code, data);
  },
};

/* ═══════════════════════════════════════════════════════
   4. STORE — now backed by CloudSync (Supabase when configured,
   localStorage fallback otherwise) for anything that needs to survive
   a student switching devices or an admin's changes needing to reach
   them. Session tokens, theme, calculator history, and the device
   fingerprint stay genuinely local — those are supposed to be
   per-device. Every method keeps its old name/signature.
═══════════════════════════════════════════════════════════════ */
const Store = {
  KEY_SESSION:   'oou_session_v5',
  KEY_ADMIN_SES: 'oou_admin_session_v5', /* sessionStorage key — legacy, unused now that admin lives at admin.html */
  KEY_CALC:      'oou_calc_hist_v5',
  KEY_THEME:     'oou_theme_v5',
  KEY_LEVEL:     'oou_level_v5',

  _ls(key, val) {
    if (val === undefined) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
    try { localStorage.setItem(key, JSON.stringify(val)); } catch(e) { console.warn('[Store] ls write failed:', e); }
  },

  /* Session — genuinely per-device ("am I logged in on THIS browser").
     The actual student record it points to is re-fetched live from the
     shared 'students' collection on every dashboard visit (see
     Auth.tryAutoLogin / Dashboard.render), so this snapshot is only
     ever used to know WHICH code to look up, never trusted for the
     live dept/level/expiry values themselves. */
  getSession()  { return this._ls(this.KEY_SESSION); },
  setSession(u) {
    this._ls(this.KEY_SESSION, {
      code: u.code || u.username || u.u || '',
      name: u.name || 'Student',
      level: u.level || '100L',
      dept: (u.dept || '').toUpperCase(),
      entry: u.entry === 'DE' ? 'DE' : 'UTME',     /* Direct Entry flag — must survive auto-login */
      track: u.track === 'EDU' ? 'EDU' : 'MAIN',   /* Education programme inside the main department */
      plan: u.plan || 'Premium',
      expiry: u.expiry || '2027-12-31',
      _ts: Date.now(),
    });
  },
  clearSession() { localStorage.removeItem(this.KEY_SESSION); },

  /* Legacy admin session key — the embedded in-app admin panel that
     used this was retired in favor of admin.html's own Supabase-Auth
     login. Kept only so old references don't throw; not written to. */
  getAdminSession()  { try { return JSON.parse(sessionStorage.getItem(this.KEY_ADMIN_SES)); } catch { return null; } },
  setAdminSession(r) { try { sessionStorage.setItem(this.KEY_ADMIN_SES, JSON.stringify({ role: r, _ts: Date.now() })); } catch {} },
  clearAdminSession(){ try { sessionStorage.removeItem(this.KEY_ADMIN_SES); } catch {} },

  /* Level (which level view the student is currently browsing) — this
     is a per-device UI preference, not shared data, stays local. */
  getLevel()   { return localStorage.getItem(this.KEY_LEVEL) || '100L'; },
  setLevel(l)  { localStorage.setItem(this.KEY_LEVEL, l); },

  /* Scores — shared, so a quiz taken on one device shows up if the
     student logs in on another (matches how badges/progress worked
     on your earlier version tied to Google Sheets). */
  /* How scores are kept (v2.9.2 — fixes "Quizzes Done / Best Score" showing 0 or — after a refresh):
       1. SERVER copy  — CloudSync doc 'student_scores'/uid. It is only in memory AFTER it has been
          fetched once, so syncScores() fetches it at login and at every auto-login.
       2. DEVICE copy  — localStorage, the last list we saw. Shows the right numbers instantly on a
          refresh and offline, before the server answers.
       3. PENDING list — finished quizzes not yet confirmed saved. A new result is ALWAYS added to the
          list the server already holds (never written over it), and it stays pending until the save
          succeeds, so a refresh, a bad connection or a blocked write can no longer lose it. */
  KEY_SCORES_CACHE:   'oou_scores_cache_v1',
  KEY_SCORES_PENDING: 'oou_scores_pending_v1',
  _scoreSync: {},
  _lsMap(key)         { try { const o = JSON.parse(localStorage.getItem(key) || '{}'); return (o && typeof o === 'object') ? o : {}; } catch { return {}; } },
  _lsMapSet(key, uid, list) { try { const o = this._lsMap(key); if (list && list.length) o[uid] = list; else delete o[uid]; localStorage.setItem(key, JSON.stringify(o)); } catch {} },
  _scoreId(e)         { return (e && e.reviewId) || `${e && e.code}|${e && e.date}`; },
  _scoreBase(uid) {
    const d = CloudSync.getDoc('student_scores', uid);
    if (d && Array.isArray(d.list)) return d.list;
    return this._lsMap(this.KEY_SCORES_CACHE)[uid] || [];
  },
  getScores(uid) {
    const base = this._scoreBase(uid), pend = this._lsMap(this.KEY_SCORES_PENDING)[uid] || [];
    if (!pend.length) return base;
    const seen = new Set(base.map(x => this._scoreId(x)));
    return base.concat(pend.filter(x => !seen.has(this._scoreId(x)))).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  },
  addScore(uid, e) {
    const pend = this._lsMap(this.KEY_SCORES_PENDING)[uid] || [];
    pend.push(e);
    this._lsMapSet(this.KEY_SCORES_PENDING, uid, pend);
    this._lsMapSet(this.KEY_SCORES_CACHE, uid, this.getScores(uid).slice(0, 100));
    this.syncScores(uid);
  },
  /* Load the saved scores from the server and send any pending ones. Safe to call any number of times. */
  async syncScores(uid) {
    if (!uid || uid === 'anon' || uid === 'ADMIN_PREVIEW') return;
    if (this._scoreSync[uid]) { this._scoreSync[uid] = 2; return; }      /* already running — run once more after it */
    this._scoreSync[uid] = 1;
    try {
      do {
        this._scoreSync[uid] = 1;
        const sig = this._scoreSig(uid);
        await CloudSync.getDocAsync('student_scores', uid);
        if (!CloudSync._docSeen[`student_scores/${uid}`]) break;       /* server not reachable yet: nothing is lost, it stays pending and retries on the next sync */
        const pend = this._lsMap(this.KEY_SCORES_PENDING)[uid] || [];
        if (pend.length) {
          const merged = this.getScores(uid).slice(0, 100);
          if (await CloudSync.setDoc('student_scores', uid, { list: merged })) {
            const sent = new Set(merged.map(x => this._scoreId(x)));
            this._lsMapSet(this.KEY_SCORES_PENDING, uid, (this._lsMap(this.KEY_SCORES_PENDING)[uid] || []).filter(x => !sent.has(this._scoreId(x))));
          }
        }
        this._lsMapSet(this.KEY_SCORES_CACHE, uid, this.getScores(uid).slice(0, 100));
        if (sig !== this._scoreSig(uid)) { try { if (App.state.user && Router.current === 's-dash') Dashboard.render(); } catch (e) {} }
      } while (this._scoreSync[uid] === 2);
    } catch (e) { console.warn('[Store] syncScores:', e); }
    finally { delete this._scoreSync[uid]; }
  },
  _scoreSig(uid) { const a = this.getScores(uid); return a.length + ':' + (a.length ? Math.max(...a.map(x => x.pct)) : '-'); },
  /* Everything a student's account needs from the server right after sign-in / auto-login. */
  primeStudentData(uid) {
    if (!uid || uid === 'ADMIN_PREVIEW') return;
    this.syncScores(uid); this.primeAiUsage(uid); this.primeAiSessions(uid);
  },
  /* same as primeStudentData, but returns a promise that finishes when all three are in (used by Preload.run) */
  primeAll(uid) {
    if (!uid || uid === 'ADMIN_PREVIEW') return Promise.resolve();
    return Promise.allSettled([this.syncScores(uid), this.primeAiUsage(uid), this.primeAiSessions(uid)]);
  },
  getBestScore(uid, code) { const s = this.getScores(uid).filter(x => x.code === code); return s.length ? Math.max(...s.map(x => x.pct)) : null; },
  /* Per-attempt detailed review (which questions, your answer vs the
     correct one, explanation) — kept in its OWN doc per attempt,
     'quiz_reviews/{reviewId}', rather than embedded in the score
     summary list. The summary list already keeps up to 100 entries
     per student in one doc; embedding a full 20-question breakdown in
     every one of those would blow well past the database's ~1MB/record comfort limit.
     One doc per attempt has no such ceiling problem, and — like
     student_ai_sessions — is never watch()'d in full, just fetched by
     ID on demand when a student actually taps a past attempt. */
  saveQuizReview(reviewId, data) { return CloudSync.setDoc('quiz_reviews', reviewId, data); },
  async getQuizReview(reviewId) { if(!reviewId) return null; return (await CloudSync.getDocAsync('quiz_reviews', reviewId)) || null; },
  getScoresByCourse(uid, code) { return this.getScores(uid).filter(s => s.code === code); },

  /* Calc history — trivial/ephemeral, stays local, no real reason to sync. */
  getCalcHist()  { return this._ls(this.KEY_CALC) || []; },
  addCalcHist(e) { const h = this.getCalcHist(); h.unshift(e); this._ls(this.KEY_CALC, h.slice(0, Config.calcHistoryMax)); },

  /* Admin settings — same shared doc admin.js's LS.getSettings/setSettings uses. */
  getAdminData()  { return CloudSync.getDoc('meta', 'settings') || { semester:'First Semester', examDate:'', session:'2025/2026', badges:{} }; },
  setAdminData(d) { CloudSync.setDoc('meta', 'settings', d); },

  /* Badges */
  getBadges(uid)     { const r = this.findUser(uid); if (r && Array.isArray(r.badges)) return r.badges; const d = this.getAdminData(); return (d.badges && d.badges[uid]) || []; },   /* v2.9.7: badges live in the student's own record */
  setBadge(uid, b)   { const d = this.getAdminData(); if (!d.badges) d.badges = {}; if (!d.badges[uid]) d.badges[uid] = []; if (!d.badges[uid].includes(b)) d.badges[uid].push(b); this.setAdminData(d); },
  removeBadge(uid,b) { const d = this.getAdminData(); if (d.badges && d.badges[uid]) { d.badges[uid] = d.badges[uid].filter(x => x!==b); this.setAdminData(d); } },

  /* Access codes — admin manages these, students only ever read. */
  getUsers()     { const arr = Object.values(CloudSync.getAll('students')); return arr.length ? arr : (CloudSync.isReady('students') ? [] : Config.defaultUsers); },
  setUsers(arr)  {
    const prev = CloudSync.getAll('students');
    const nextCodes = new Set(arr.map(u => u.code));
    Object.keys(prev).forEach(code => { if (!nextCodes.has(code)) CloudSync.deleteDoc('students', code); });
    arr.forEach(u => CloudSync.setDoc('students', u.code, u));
  },
  findUser(code) { return CloudSync.getDoc('students', code.trim()) || null; },

  /* Per-student course overrides — set by admin on top of the department
     default list. { add: ['CODE',...], remove: ['CODE',...] } */
  getCourseOverrides(code) {
    return CloudSync.getDoc('course_overrides', code) || { add: [], remove: [] };
  },

  /* ── AI plan (Plus tier) ──
     Two fields live directly on the student record (same doc as
     dept/level/expiry/maxDevices, in the 'students' collection —
     already fully watched/live for the student portal, see App boot):
       aiPlan:          'free' | 'plus'  (independent of the legacy
                          cosmetic `plan` field, which just displays
                          "★ Premium" on the profile and is unrelated
                          to AI-tier gating — kept separate on purpose
                          so repurposing this doesn't silently change
                          what every existing student's profile shows)
       aiPlanExpiresAt: epoch ms, or 0/undefined if never upgraded
     No cron, no webhook — admin sets these manually from the Student
     Details panel after confirming payment themselves (see admin.js
     AdminApp.upgradeToPlus/revertToFree). Every check below is just
     Date.now() vs aiPlanExpiresAt, exactly like every other
     client-side rule already in this app (device caps, badges, etc). */
  isPlusActive(uid) {
    const u = this.findUser(uid);
    return !!(u && u.aiPlan === 'plus' && u.aiPlanExpiresAt && Date.now() < u.aiPlanExpiresAt);
  },
  isExamPassActive(uid) {
    const u = this.findUser(uid);
    return !!(u && u.aiPlan === 'exampass' && u.aiPlanExpiresAt && Date.now() < u.aiPlanExpiresAt);
  },
  aiPlanDaysLeft(uid) {
    const u = this.findUser(uid);
    if (!u || !u.aiPlanExpiresAt) return 0;
    return Math.max(0, Math.ceil((u.aiPlanExpiresAt - Date.now()) / 86400000));
  },
  /* The tier label purely for display — priority mirrors the limit
     check below (Exam Pass > Plus > Badge > Free), so a student never
     sees a lower tier than what they actually get for their daily
     uses. */
  aiTierLabel(uid) {
    if (this.isExamPassActive(uid)) return 'exampass';
    if (this.isPlusActive(uid)) return 'plus';
    if (this.getBadges(uid).length > 0) return 'badge';
    return 'free';
  },

  /* AI daily-use rate gate — shared by BOTH the one-shot summarizer
     and the persistent AI Study Assistant chat (same counter, same
     limit check). Priority: Exam Pass (unlimited) if active > Plus
     (10/day) if active > Badge Holder (3/day) if any badge earned >
     Free (1/day). Shared via Supabase so the daily count can't just
     be reset by switching devices. */
  _pdfLimit(uid) {
    if (this.isExamPassActive(uid)) return Config.aiTiers.exampass;
    if (this.isPlusActive(uid)) return Config.aiTiers.plus;
    if (this.getBadges(uid).length > 0) return Config.aiTiers.badge;
    return Config.aiTiers.free;
  },
  getPDFUsage(uid) {
    const u = CloudSync.getDoc('student_pdf_usage', uid) || {};
    const today = new Date().toISOString().slice(0,10);
    if (u.date !== today) return { count: 0, date: today };
    return { count: u.count || 0, date: today };
  },
  /* Best-effort one-time fetch so a fresh page load / new device sees
     today's real count immediately, not just after this tab's own
     first write (see CloudSync.getDocAsync). Safe to call any number
     of times — it's a no-op once already cached. */
  async primeAiUsage(uid) { await CloudSync.getDocAsync('student_pdf_usage', uid); },
  canUsePDF(uid) { const u = this.getPDFUsage(uid); return u.count < this._pdfLimit(uid); },
  /* v2.9.5: display only. The Edge Function counts the real use on the server (a student's browser can no longer write this row);
     the true number comes back in the response and replaces this local guess (see ai-client.js). */
  recordPDFUse(uid) {
    const u = this.getPDFUsage(uid);
    CloudSync.cacheDocLocal('student_pdf_usage', uid, { date: u.date, count: (u.count || 0) + 1 });
  },
  pdfUsesLeft(uid) { const u = this.getPDFUsage(uid); return Math.max(0, this._pdfLimit(uid) - u.count); },

  /* PDF history — saved per student per course, shared doc per uid
     holding a map of courseCode -> array (keeps this to one doc per
     student instead of one per student-per-course). */
  getPDFHistory(uid, courseCode) {
    const doc = CloudSync.getDoc('student_pdf_history', uid) || {};
    return (doc[courseCode]) || [];
  },
  addPDFHistory(uid, courseCode, entry) {
    const doc = CloudSync.getDoc('student_pdf_history', uid) || {};
    const h = doc[courseCode] || [];
    h.unshift({ ...entry, ts: Date.now() });
    doc[courseCode] = h.slice(0, 10);
    CloudSync.setDoc('student_pdf_history', uid, doc);
  },

  /* ── AI Study Assistant — saved chat sessions ──
     One Supabase doc per student ('student_ai_sessions'/uid) holding
     their full session list — same one-doc-per-student shape as
     student_pdf_history, kept under the database's ~1MB/record comfort limit by
     StudyChat._persist (caps session count AND prunes older
     attachment blobs first if a write would go over budget). Separate
     collection from the legacy student_pdf_history so the one-shot
     summarizer's existing saved results are left completely
     untouched. */
  async primeAiSessions(uid) { await CloudSync.getDocAsync('student_ai_sessions', uid); },
  getAiSessions(uid) {
    const doc = CloudSync.getDoc('student_ai_sessions', uid) || {};
    return doc.sessions || [];
  },
  setAiSessions(uid, sessions) {
    return CloudSync.setDoc('student_ai_sessions', uid, { sessions });
  },

  /* Today's logins — feeds the admin Overview's "Active Today" stat.
     Nothing was ever writing to this before (only admin.js's getter
     existed), so that stat was always empty. Fire-and-forget on
     purpose — this should never hold up the login flow if it's slow. */
  recordTodayLogin(code) { if (CloudSync._legacyServer) CloudSync.recordLogin(code); },   /* v2.9.7: the server login records last-seen itself; only an un-upgraded database still needs this call */

  /* Blacklist — instant suspension, same shared doc as admin.js */
  getBlacklist()     { return (CloudSync.getDoc('meta', 'blacklist') || {}).codes || []; },
  isBlacklisted(code){ return this.getBlacklist().includes(code) || CloudSync.isSuspended(code); },
  blacklist(code)    { const b = this.getBlacklist(); if (!b.includes(code)) { b.push(code); CloudSync.setDoc('meta', 'blacklist', { codes: b }); } },
  unblacklist(code)  { CloudSync.setDoc('meta', 'blacklist', { codes: this.getBlacklist().filter(c => c !== code) }); },

  /* Device lock — shared doc so the cap is real, not per-admin-device.
     Uses a transaction (not a plain read-then-write) specifically
     because this is a "check current count, then decide" operation —
     two devices logging in within the same second or two could
     otherwise both read the cache before either write has propagated,
     and both get let in even at a 1-device cap. A transaction resolves
     the check against Supabase's actual current server value instead. */
  getDevices()         { return CloudSync.getDoc('meta', 'devices') || {}; },
  setDevices(d)        { CloudSync.setDoc('meta', 'devices', d); },
  getDevicesForCode(code) { return this.getDevices()[code] || []; },
  /* The device limit is enforced by the SERVER (it knows this student's max devices). */
  async registerDevice(code, deviceId, maxDevices) {
    return CloudSync.registerDevice(code, deviceId); /* { ok, timedOut?, code?, reason? } */
  },
  /* Returns the write's success/failure so callers can confirm the reset
     actually reached Supabase, instead of declaring success the instant
     the (fire-and-forget) write is kicked off. */
  resetDevices(code) {
    const devs = this.getDevices(); delete devs[code];
    return CloudSync.setDoc('meta', 'devices', devs);
  },

  /* Theme — per-device preference, stays local on purpose. */
  getTheme()   { return localStorage.getItem(this.KEY_THEME) || 'dark'; },
  setTheme(t)  { localStorage.setItem(this.KEY_THEME, t); },
};

/* Device ID — was a hash of userAgent+language+screen size, which
   collides for real: any two students on the same phone model, same
   language, same screen resolution (extremely common — think two
   people with the same budget Android phone) produced the IDENTICAL
   device ID and silently shared one "device slot" against the cap.
   Replaced with crypto.randomUUID(), which is genuinely unique per
   device with no collision risk at all — still cached in localStorage
   so it stays stable across logins on the same device. Storage key
   bumped to v6 so no device ever inherits a stale, collision-prone v5
   fingerprint. */
/* v2.9.7: a short human label for the device ("Android · Chrome") so the admin can tell a student's devices apart. No personal data. */
function _deviceLabel() {
  try {
    const ua = navigator.userAgent || '';
    const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Device';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return os + ' · ' + br;
  } catch (e) { return ''; }
}
function _deviceId() {
  const k = 'oou_did_v6';
  let id = localStorage.getItem(k);
  if (!id) {
    id = (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      /* Fallback for the rare browser without crypto.randomUUID — still
         far higher entropy than the old fingerprint hash. */
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
          const r = Math.random()*16|0, v = c==='x' ? r : (r&0x3|0x8);
          return v.toString(16);
        });
    localStorage.setItem(k, id);
  }
  return id;
}

/* ═══════════════════════════════════════════════════════
   PDF.js (PdfJs), the calculator, CGPA, Week Quiz and the AI tools are ordinary <script> tags in index.html.
   Nothing is loaded "when you tap". `PdfJs.load()` only points PDF.js at its worker.
   `Preload.run()` (below) downloads what a student needs while the loader is still showing.
═══════════════════════════════════════════════════════ */
const PdfJs = {
  PDFJS: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  async load() {
    if (!window.pdfjsLib) {   /* the <script id="pdfjs-tag"> in index.html is still arriving — wait for it (max 8 s) */
      const tag = document.getElementById('pdfjs-tag');
      if (tag) await new Promise(r => { tag.addEventListener('load', r); tag.addEventListener('error', r); setTimeout(r, 8000); });
    }
    if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = this.WORKER;
  },
};

/* Silent download of everything a student needs, run while the loader is on screen (login and auto-login),
   so nothing is waiting on a network call after the dashboard appears. Capped so a bad connection can never trap anyone. */
const Preload = {
  async run(u, capMs = 12000) {
    const real = !!(u && u.code && u.code !== 'ADMIN_PREVIEW');
    if (navigator.onLine === false) {            /* offline: no downloads — just load scores / AI data from the copy saved on the device (max 2 s) */
      if (real) await Promise.race([Store.primeAll(u.code), new Promise(r => setTimeout(r, 2000))]);
      return;
    }
    const jobs = [];
    jobs.push(PdfJs.load().catch(() => {}));
    jobs.push(fetch(PdfJs.WORKER).then(r => r.arrayBuffer()).catch(() => {}));   /* worker file: cached by the service worker */
    if (real) {
      jobs.push((async () => {
        /* the server records which browser owns this code the moment it answers — do that FIRST, then read the student's own data */
        if (!(CloudSync._studentSeen || {})[u.code]) await CloudSync.lookupStudent(u.code);
        await Store.primeAll(u.code);
        await this._content(u);
      })().catch(e => console.warn('[Warm]', e && e.message || e)));
    }
    let timedOut = false;
    await Promise.race([Promise.allSettled(jobs), new Promise(r => setTimeout(() => { timedOut = true; r(); }, capMs))]);
    if (timedOut) { try { showToast('Slow connection — your materials will finish loading in the background.', 3500); } catch (e) {} }
  },
  async _content(u) {
    try {
      const dept = (u.dept || '').toUpperCase();
      if (!dept || dept === 'ALL') return;
      const ov = Store.getCourseOverrides(u.code) || {};
      let codes = AdminPanel.getLiveCourses().filter(c => _courseForDept(c, dept)).map(c => c.code);
      codes = [...new Set([...codes, ...(ov.add || [])])].filter(c => !(ov.remove || []).includes(c));
      const have = new Set(await CloudSync.listIds('course_content'));
      const lvl = u.level === 'ALL' ? '' : u.level;
      codes = codes.filter(c => have.has(c)).sort((a, b) => (_codeLevel(b) === lvl) - (_codeLevel(a) === lvl)).slice(0, 24);
      let i = 0;
      const worker = async () => { while (i < codes.length) { const c = codes[i++]; try { await IDB.get(c); } catch (e) {} } };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } catch (e) { console.warn('[Warm]', e && e.message || e); }
  },
};

/* ═══════════════════════════════════════════════════════
   5. ROUTER
═══════════════════════════════════════════════════════ */
const Router = {
  current: null,
  _hooks:  {},
  onEnter(id, fn) { this._hooks[id] = fn; },
  go(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById(id);
    if (el) el.classList.add('active');
    this.current = id;
    window.scrollTo(0,0);
    document.querySelectorAll('.bn-btn[data-target]').forEach(b => b.classList.toggle('active', b.dataset.target === id));
    if (this._hooks[id]) this._hooks[id]();
  },
};

/* ═══════════════════════════════════════════════════════
   APP LOADER — the construction-site screen (markup + CSS live in index.html as #app-loader).
   Shown while the app starts and while a student signs in. A 25-second safety hides it no
   matter what, so it can never trap a student.
═══════════════════════════════════════════════════════ */
const AppLoader = {
  _t:null, _r:null, _i:0,
  TIPS:[
    '📚 Tip: testing yourself beats re-reading — take a quiz after every topic.',
    '⏱ Study in 25-minute focus blocks, then rest for 5. Short breaks keep your mind sharp.',
    '🧠 Spaced revision works: review today’s notes tomorrow, then again in a week.',
    '✍️ Explain a concept in your own words — if you can teach it, you know it.',
    '💤 Sleep locks in what you studied. Don’t trade it for an all-nighter.',
    '🎯 Practise past questions — they show you how examiners think.',
    '📈 Economics: opportunity cost is what you give up to get your next-best choice.',
    '🧮 Accounting: Assets = Liabilities + Equity — every entry must keep it balanced.',
    '🚩 In CBT, flag the tough ones and come back — bank the easy marks first.',
    '📝 Read every option before you choose — watch for words like “except” and “not”.',
    '🔁 Mistakes are data: read the explanation for every question you got wrong.',
    '📖 Skim the headings first, then read — your brain builds a map before the details.',
    '💧 Water and a short walk help your focus more than another cup of coffee.',
    '🏗️ Big results are built brick by brick — one topic at a time.'
  ],
  _el(){ return document.getElementById('app-loader'); },
  show(title){
    const e=this._el(); if(!e) return;
    window.__appLoaderBooted=true;
    const h=e.querySelector('.ld-title'); if(h&&title) h.textContent=title;
    e.classList.add('on'); e.setAttribute('aria-hidden','false');
    if(!this._r){ this._i=Math.floor(Math.random()*this.TIPS.length); this._tip(false); this._r=setInterval(()=>this._tip(true),3800); }
    clearTimeout(this._t); this._t=setTimeout(()=>this.hide(),25000);
  },
  hide(){
    const e=this._el(); if(!e) return;
    clearTimeout(this._t); clearInterval(this._r); this._r=null;
    e.classList.remove('on'); e.setAttribute('aria-hidden','true');
  },
  _tip(fade){
    const t=document.querySelector('#app-loader .ld-tip'); if(!t) return;
    const next=()=>{ t.textContent=this.TIPS[this._i++%this.TIPS.length]; t.classList.remove('fade'); };
    if(fade){ t.classList.add('fade'); setTimeout(next,350); } else next();
  },
};

/* ═══════════════════════════════════════════════════════
   6. AUTH — pure local, no GAS
═══════════════════════════════════════════════════════ */
const Auth = {
  _showErr(msg)   { const e=document.getElementById('lg-error'); if(!e) return; e.textContent=msg; e.style.display='block'; },
  _clearErr()     { const e=document.getElementById('lg-error'); if(e){ e.style.display='none'; e.textContent=''; } },
  _setLoading(on) {
    const btn=document.getElementById('btn-login'); const txt=document.getElementById('btn-login-text');
    if(btn) btn.disabled=on;
    if(txt) txt.innerHTML=on?'<span class="spinner"></span> Verifying…':'Login to Your Account →';
    if(on) AppLoader.show('Opening your study space…'); else AppLoader.hide();
  },

  /* ── Website Access Control (set from admin → Settings) ── */
  _lockInfo() { const a = CloudSync.getDoc('meta', 'access_control'); return (a && a.studentLoginLocked === true) ? a : null; },
  _lockMsg() {
    const a = this._lockInfo(); if (!a) return '';
    return (a.message && a.message.trim()) || 'Student access is temporarily closed. Please check back closer to exam time.';
  },
  _syncLockBanner() {
    const e = document.getElementById('lg-error'); if (!e) return;
    const m = this._lockMsg();
    if (m) { e.textContent = '🔒 ' + m; e.style.display = 'block'; e.dataset.lock = '1'; }
    else if (e.dataset.lock) { e.style.display = 'none'; e.textContent = ''; delete e.dataset.lock; }
  },
  async _staffLogin(email, password) {
    this._setLoading(true);
    try {
      const r = await CloudSync.staffLogin(email, password);
      if (!r.ok) { this._showErr('Invalid staff e-mail or password.'); return; }
      showToast('✓ Welcome — opening the admin dashboard…');
      AppLoader.show('Opening the admin dashboard…');
      location.href = 'admin.html';
    } finally { this._setLoading(false); }
  },
  /* Admin looks at the student side (no student code, no device slot used). */
  _enterPreview() {
      this._setLoading(true);
      const sess = { code:'ADMIN_PREVIEW', name:'Admin Preview', dept:'ALL', level:'ALL', expiry:'2099-12-31T00:00:00.000Z', maxDevices:999, aiPlan:'exampass', aiPlanExpiresAt: Date.now()+100*365*24*60*60*1000, username:'ADMIN_PREVIEW' };
      Store.setSession(sess);
      App.state.user = sess;
      App.state.allowedLevel = 'ALL';
      App.state.level = '100L';
      Store.setLevel(App.state.level);
      App.state._isAdminPreview = true; /* used to surface the live network-speed indicator, same as the admin dashboard */
      this._setLoading(false);
      showToast('✓ Admin preview access granted!');
      this.continueToApp();
  },

  async handleLogin() {
    let name = (document.getElementById('inp-user')?.value||'').trim();
    const code = (document.getElementById('inp-pass')?.value||'').trim();
    this._clearErr();
    if (!name || !code) { this._showErr('Enter your name and activation code.'); return; }

    /* Admin preview account — hardcoded here on purpose, never touches
       Supabase/Store.findUser/device registration at all, so it logs
       in instantly even fully offline and never counts against any
       student's device cap. dept:'ALL' and level:'ALL' are the SAME
       sentinel values the real course-grid/level-switcher code already
       understands for a normal student (see the course grid and the
       level-switcher click handler below) — this reuses that existing,
       already-correct logic instead of adding new special-casing that
       could drift out of sync with how real access works. */
    /* Staff (admin) sign-in from this same page: type the admin e-mail in the
       Name box and the admin password in the Code box. Checked by Supabase's
       server — no password is stored in this file. On success we go to the
       admin dashboard. Always allowed, even while student access is locked. */
    if (name.includes('@')) { return this._staffLogin(name, code); }

    /* Website Access Control — blocks everyone except a real admin preview. */
    { const lm = this._lockMsg(); if (lm) { this._showErr(lm); return; } }


    this._setLoading(true);
    await new Promise(r => setTimeout(r, 350)); /* brief UX pause */
    if (App._dataReady) await App._dataReady; /* course/dept/faculty data loaded in the background while typing — almost always already done by now */
    { const lm = this._lockMsg(); if (lm) { this._showErr(lm); this._setLoading(false); return; } }
    try {
      /* Supabase: the student list is private, so ask the server for just this one code */
      await CloudSync.lookupStudent(code);   /* v2.9.6: ALWAYS ask the server — also when this browser holds an admin session (its saved student list can be empty/stale, which showed a false "Invalid code") */
      if (CloudSync._rateLimited) { this._showErr('Too many wrong attempts. Please wait about 10 minutes and try again, or contact admin.'); this._setLoading(false); return; }
      if (CloudSync._retired) { this._showErr('This access code has been retired. Contact admin if you think this is a mistake.'); this._setLoading(false); return; }
      if (CloudSync._deviceBlocked) { const _m = CloudSync._deviceBlocked.max || 1; this._showErr(`This code is already active on ${_m} device${_m>1?'s':''}. Contact admin to add more device access.`); this._setLoading(false); return; }
      let u = Store.findUser(code);
      if (!u && CloudSync._lookupFailed) { this._showErr('Could not reach the server. Check your connection and try again.'); this._setLoading(false); return; }
      /* Was a real bug users hit: watch('students') has a 10s bounded
         timeout that can resolve with an EMPTY cache on a slow
         connection (the listener keeps running in the background and
         fills in real data moments later — see cloud-sync.js). If that
         happened, a perfectly valid code would show "Invalid code"
         here purely because the student list hadn't actually arrived
         yet — then work fine on the very next attempt once it had.
         Rather than trust a cache that might not really be populated,
         check whether 'students' is genuinely ready; if not, give the
         still-running listener a few more seconds before concluding
         the code itself is the problem. */
      if (!u && !CloudSync.isReady('students')) {
        this._showErr('Still loading student records — please wait a moment…');
        for (let i = 0; i < 16 && !u; i++) { // up to ~8s of polling, 500ms apart
          await new Promise(r => setTimeout(r, 500));
          u = Store.findUser(code);
          if (CloudSync.isReady('students') && !u) break; // real data arrived and genuinely has no match — stop waiting
        }
        this._clearErr();
      }
      if (!u) { this._showErr('Invalid code. Contact admin for your activation code.'); return; }
      if (new Date(u.expiry) < new Date()) { this._showErr('Your access has expired. Contact admin to renew.'); return; }
      /* Instant suspension */
      if (Store.isBlacklisted(code)) { this._showErr('Your access has been suspended. Contact admin.'); return; }
      /* Hard device lock — v2.9.7: the SERVER login already checked the seat (a refused device never reaches this line).
         Only a database that has not been upgraded yet (_legacyServer) still needs the separate register_device call. */
      const maxDev = u.maxDevices || 1;
      if (CloudSync._legacyServer) {
        const devResult = await Store.registerDevice(code, _deviceId(), maxDev);
        if (!devResult.ok) {
          if (devResult.timedOut) {
            this._showErr('Could not verify device access — check your connection and try again.');
          } else if (devResult.code === 'permission-denied') {
            this._showErr('Login is temporarily unavailable (server permissions). Please contact admin — this is not a device limit issue.');
          } else {
            this._showErr(`This code is already active on ${maxDev} device${maxDev>1?'s':''}. Contact admin to add more device access.`);
          }
          return;
        }
      }
      /* Write student's name to their user record if it was blank */
      if (name && (!u.name || !u.name.trim())) {
        name = name.replace(/[<>"`]/g, '').trim().slice(0, 80);
        const allUsers = Store.getUsers();
        const ui = allUsers.findIndex(x => x.code === code.trim());
        if (ui >= 0) { allUsers[ui].name = name; Store.setUsers(allUsers); }
      }
      /* Record today's login so the admin Overview's "Active Today" stat
         actually reflects real logins — nothing was ever writing this
         before, only reading it, so it always showed close to nothing. */
      Store.recordTodayLogin(code);
      if (CloudSync.trackStudent) CloudSync.trackStudent(code);
      const sess = { ...u, name: name || u.name || code, username: code };
      Store.setSession(sess);
      /* Fire-and-forget: prefetch this student's AI usage counter and
         saved chat sessions (and their quiz scores) so everything is
         accurate the FIRST time they are needed, not just after
         their first write in this tab. */
      App.state.user         = sess;
      App.state.allowedLevel = u.level;
      App.state.level        = u.level === 'ALL' ? '100L' : u.level;
      Store.setLevel(App.state.level);
      AppLoader.show('Downloading your study materials…');
      await Preload.run(sess);   /* silent pre-download — the dashboard opens with everything already on the device */
      showToast('✓ Access granted!');
      this.continueToApp();   /* v2.9.6: no payment screen after login — a code that logs in is already active. "Get Access" on the login page still opens it. */
    } finally { this._setLoading(false); }
  },

  _openPaywall(fromLogin=false) {
    this._pendingLogin = fromLogin;
    const m=document.getElementById('pay-modal'); const c=document.getElementById('btn-pay-continue');
    if(m) m.classList.add('open'); if(c) c.style.display=fromLogin?'block':'none';
    document.body.style.overflow='hidden';
  },

  closePaywall() {
    document.getElementById('pay-modal')?.classList.remove('open');
    document.body.style.overflow='';
    if(this._pendingLogin && App.state.user){ this._pendingLogin=false; this._afterLogin(); }
  },

  continueToApp() {
    this._pendingLogin=false;
    document.getElementById('pay-modal')?.classList.remove('open');
    document.body.style.overflow='';
    this._afterLogin();
  },

  _afterLogin() {
    App.state.semView = null; /* start on the admin's current semester */
    App.state.courseQuery = ''; App.state.courseSearchOpen = false;
    ['inp-user','inp-pass'].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=''; });
    this._clearErr();
    document.getElementById('calc-fab')?.classList.add('visible');
    const _u = App.state.user;
    if (Options.needsPick(_u)) { Options.show(_u, () => this._enterDash()); return; }
    this._enterDash();
  },

  _enterDash() {
    Dashboard.render();
    Router.go('s-dash');
    this._startSuspensionWatch();
  },

  _startSuspensionWatch() {
    if (this._suspWatcher) clearInterval(this._suspWatcher);
    this._suspWatcher = setInterval(() => {
      const u = App.state.user;
      if (!u) { clearInterval(this._suspWatcher); return; }
      const code = u.code || u.username || '';
      if (Store.isBlacklisted(code)) {
        clearInterval(this._suspWatcher);
        showToast('⚠ Your account has been suspended. Logging out.', 4000);
        setTimeout(() => this.logout(), 2500);
      }
    }, 30000);
  },

  tryAutoLogin() {
    const sess=Store.getSession();
    if(!sess||!sess.code) return false;
    const _isAdm = !!(CloudSync.isAdminSession && CloudSync.isAdminSession());
    /* Website Access Control: a locked site never auto-opens for students (their session is kept, so it resumes after unlock) */
    if (this._lockMsg() && !_isAdm) { this._syncLockBanner(); return false; }
    /* Preview sessions are only valid for a signed-in admin in Supabase mode */
    if (sess.code==='ADMIN_PREVIEW' && !_isAdm) { Store.clearSession(); return false; }
    /* Re-fetch the LIVE record by code instead of trusting the snapshot
       saved at original login — otherwise admin changes (dept, level,
       course overrides, expiry) never show until the student logs out
       and back in. Only identity (the code) needs to persist here. */
    const u=Store.findUser(sess.code)||sess;
    if(new Date(u.expiry)<new Date()){ Store.clearSession(); return false; }
    /* Instant suspension check */
    if(Store.isBlacklisted(u.code)){ Store.clearSession(); return false; }
    Store.setSession(u); /* keep the cached copy fresh too */
    if (CloudSync.trackStudent && u.code!=='ADMIN_PREVIEW') CloudSync.trackStudent(u.code);
    Store.recordTodayLogin(u.code);
    App.state.user         = { ...u, username: u.code };
    App.state.allowedLevel = u.level||'100L';
    App.state.level        = App.state.allowedLevel==='ALL'?'100L':App.state.allowedLevel;
    document.getElementById('calc-fab')?.classList.add('visible');
    Dashboard.render();
    Router.go('s-dash');
    setTimeout(() => this._refreshSelf(), 800);   /* scores / AI data are downloaded by Preload.run() while the loader shows */
    return true;
  },

  /* Quietly refresh this student's own record from the server (admin may have changed their
     level / entry type / track / suspension while they were away or offline). */
  async _refreshSelf() {
    const u = App.state.user;
    if (!u || !u.code || u.code === 'ADMIN_PREVIEW' || (CloudSync.isAdminSession && CloudSync.isAdminSession())) return;
    const rec = await CloudSync.lookupStudent(u.code);
    if (!rec || !App.state.user || App.state.user.code !== u.code) return;
    if (CloudSync.isSuspended(u.code)) { showToast('This code has been suspended.', 5000); this.logout(); return; }
    const keys = ['dept', 'level', 'entry', 'track', 'expiry', 'name'];
    if (!keys.some(k => String(rec[k] || '') !== String(u[k] || ''))) return;
    App.state.user = { ...u, ...rec, username: u.code };
    Store.setSession(App.state.user);
    try { Dashboard.render(); } catch (e) {}
  },

  logout() {
    try { QuizEngine.saveProgress(); } catch(e) {}
    if(window.QuizEngine) QuizEngine.stopTimer();
    App.state.user=null; App.state.course=null; App.state.quiz.active=false; App.state.allowedLevel='100L';
    Store.clearSession();
    document.getElementById('calc-fab')?.classList.remove('visible');
    document.getElementById('calc-panel')?.classList.remove('open');
    /* Hide PDF FAB */
    document.getElementById('btn-pdf-summarizer')?.style && (document.getElementById('btn-pdf-summarizer').style.display='none');
    Router.go('s-login');
  },

  copyAcct(btnId) {
    const num=Config.payment.acct; const btn=document.getElementById(btnId||'btn-copy-acct');
    const done=()=>{ if(!btn) return; btn.textContent='✓ Copied!'; btn.classList.add('copied'); setTimeout(()=>{ btn.innerHTML='📋 Copy Account Number'; btn.classList.remove('copied'); },2400); };
    if(navigator.clipboard){ navigator.clipboard.writeText(num).then(done).catch(()=>_fallback(num,done)); }
    else _fallback(num,done);
    function _fallback(t,cb){ const el=document.createElement('textarea'); el.value=t; el.style.cssText='position:fixed;opacity:0'; document.body.appendChild(el); el.select(); try{ document.execCommand('copy'); }catch{} document.body.removeChild(el); cb(); }
  },

  togglePw() {
    const i=document.getElementById('inp-pass'); const b=document.getElementById('pw-toggle');
    if(!i||!b) return; i.type=i.type==='password'?'text':'password'; b.textContent=i.type==='password'?'👁':'🙈';
  },
};

/* ═══════════════════════════════════════════════════════
   7. ADMIN AUTH — direct login, session survives refresh
═══════════════════════════════════════════════════════ */
const AdminAuth = {
  _role: null,

  /* Called on boot — restore session from sessionStorage */
  tryRestore() {
    const s=Store.getAdminSession();
    if(!s||!s.role) return false;
    this._role=s.role;
    return true;
  },

  getRole() { return this._role; },

  showLogin() {
    /* Admin portal is now at admin.html */
    window.location.href = 'admin.html';
  },

  tryLogin() {
    /* Retired — the real admin login (with its passphrase second factor)
       lives at admin.html now. Never grant access from here. */
    window.location.href = 'admin.html';
  },

  logout() {
    this._role=null;
    Store.clearAdminSession();
    Router.go('s-admin-login');
    showToast('Admin session ended.');
  },
};

/* ═══════════════════════════════════════════════════════
   8. DASHBOARD
═══════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════
   SEMESTERS — one tidy place that understands every way a semester
   can be written ("First", "first semester", 1, "1", "2nd", "Harmattan",
   "Rain"…) and decides which semester a course belongs to.
   Rule: the admin's "Current Semester" (Settings) is what students see
   by default. A course's own semester comes from the Courses tab; if that
   is empty it falls back to metadata.semester in the course JSON.
   Courses live on from year to year — only the Current Semester / Session
   in Settings changes, so nothing has to be re-uploaded each semester.
═══════════════════════════════════════════════════════ */
/* Direct Entry (DE): a course may be moved to a higher level for DE students of certain
   departments (set per course in the admin Courses tab). Everyone else sees it at its normal level. */
function _courseLevelFor(c, u) {
  const base = _codeLevel(c.code);
  if (u && u.entry === 'DE' && c && Array.isArray(c.deDepts) && c.deDepts.length) {
    const mine = _deptKeys(u.dept || '').map(x => String(x).toUpperCase());
    if (c.deDepts.map(x => String(x).toUpperCase()).some(x => mine.includes(x))) return c.deLevel || '200L';
  }
  return base;
}


/* ═══ FIELD / OPTION PICKER — shown once, before the dashboard, to students whose programme has several fields ═══ */
const Options = {
  rec(u) { const d = String((u && u.dept) || '').toUpperCase(); return CloudSync.getDoc('departments', d) || {}; },
  list(u) { const r = this.rec(u); return Array.isArray(r.options) ? r.options.map(x => String(x).trim()).filter(Boolean) : []; },
  needsPick(u) {
    if (!u || u.code === 'ADMIN_PREVIEW' || u.option) return false;
    if (!this.list(u).length) return false;
    const from = parseInt(this.rec(u).optionLevel) || 200;
    const lv = parseInt(u.level) || parseInt(App.state.level) || 100;
    return lv >= from;
  },
  show(u, done) {
    const opts = this.list(u); let picked = '';
    document.getElementById('option-picker')?.remove();
    const ov = document.createElement('div'); ov.id = 'option-picker';
    ov.style.cssText = 'position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;padding:18px;background:#0b1424;overflow:auto';
    const esc = x => String(x).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    ov.innerHTML = `<div style="width:min(460px,100%);background:#13213a;border:1px solid rgba(255,255,255,.16);border-radius:16px;padding:22px;color:#fff;font-family:inherit">
      <div style="font-size:20px;font-weight:800;margin-bottom:6px">Choose your field</div>
      <div style="font-size:13px;opacity:.8;line-height:1.5;margin-bottom:14px">${esc(_deptInfo(u.dept).name || u.dept)} has different fields. Pick the one you are studying — you will only see the courses for your field. You can pick <b>once</b>; ask your admin if you choose wrongly.</div>
      <div id="opt-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px">${opts.map(o => `<button type="button" data-o="${esc(o)}" style="text-align:left;padding:13px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.06);color:#fff;font-size:14px;font-weight:600;cursor:pointer">${esc(o)}</button>`).join('')}</div>
      <button id="opt-ok" type="button" disabled style="width:100%;padding:13px;border-radius:10px;border:0;background:#FFCC00;color:#1E160C;font-weight:800;font-size:15px;opacity:.5;cursor:pointer">Confirm my field</button>
      <div style="text-align:center;margin-top:12px"><a id="opt-skip" href="#" style="color:#9fb4d8;font-size:12px">Skip for now (I will choose later)</a></div>
    </div>`;
    document.body.appendChild(ov);
    const ok = ov.querySelector('#opt-ok');
    ov.querySelectorAll('#opt-list button').forEach(b => b.addEventListener('click', () => {
      picked = b.dataset.o;
      ov.querySelectorAll('#opt-list button').forEach(x => { x.style.background = 'rgba(255,255,255,.06)'; x.style.borderColor = 'rgba(255,255,255,.22)'; });
      b.style.background = 'rgba(255,204,0,.22)'; b.style.borderColor = '#FFCC00';
      ok.disabled = false; ok.style.opacity = '1';
    }));
    ok.addEventListener('click', async () => {
      if (!picked) return;
      ok.disabled = true; ok.textContent = 'Saving…';
      const saved = await CloudSync.setStudentOption(u.code || u.username, picked);
      if (!saved) { ok.disabled = false; ok.textContent = 'Confirm my field'; showToast('⚠ Could not save — check your connection and try again.', 4000); return; }
      u.option = picked; if (App.state.user) App.state.user.option = picked;
      ov.remove(); done();
    });
    ov.querySelector('#opt-skip').addEventListener('click', e => { e.preventDefault(); ov.remove(); done(); });
  },
};

const Sem = {
  norm(v) {
    const t = String(v == null ? '' : v).toLowerCase().trim();
    if (!t) return '';
    if (/^(1|1st|first|harmattan)/.test(t)) return 'First';
    if (/^(2|2nd|second|rain)/.test(t)) return 'Second';
    return '';
  },
  current() { return this.norm(Store.getAdminData().semester) || 'First'; },
  /* 'switch' (default): current semester first, student may peek at the other
     'only': current semester only     'all': everything together (old behaviour) */
  mode() { const m = Store.getAdminData().semesterView; return (m === 'only' || m === 'all') ? m : 'switch'; },
  ofCourse(crs, data) { return this.norm(crs && crs.semester) || this.norm(data && data.metadata && data.metadata.semester); },
  label(n) { return n ? `${n} Semester` : ''; },
  /* the other semester is only open to students the admin marked as having paid for both */
  bothPaid(u) { return !!(u && (u.code === 'ADMIN_PREVIEW' || u.bothSems === true || u.bothSems === 'true')); },
};

const Dashboard = {
  render() {
    let u=App.state.user; if(!u) return;
    /* Re-sync from the live record on every visit to the dashboard, not
       just at login — so admin changes to dept/level/courses show up
       without the student needing to log out and back in. */
    const live=Store.findUser(u.code);
    if(live){
      u = App.state.user = { ...live, username: live.code };
      App.state.allowedLevel = live.level||'100L';
      if(App.state.allowedLevel!=='ALL') App.state.level = App.state.allowedLevel;
    }
    const level=App.state.level||'100L';
    const dept=(u.dept||'ECN').toUpperCase();
    const s=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v; };
    s('d-name',u.name||'Student');
    s('d-info',`${level} — ${_deptInfo(dept).faculty||'OOU'}${Sem.mode()!=='all'?` · ${Sem.label(Sem.current())}`:''}`);
    /* Update side menu header */
    const snName=document.getElementById('side-user-name');
    const snDept=document.getElementById('side-user-dept');
    if(snName) snName.textContent=u.name||'Student';
    if(snDept) snDept.textContent=`${_deptInfo(dept).name||dept} | ${level}`;
    /* Session/semester line — reads the same admin-editable fields the
       Settings tab writes to (meta/settings.session, .semester), so this
       never needs a manual code edit again. Falls back to a year-free
       label if admin hasn't set a session yet, rather than ever showing
       a hardcoded date that could silently go stale for years. */
    const adminData=Store.getAdminData();
    s('d-session-sub',`Premium Portal${adminData.session?` — ${adminData.session}`:''}${adminData.semester?` · ${adminData.semester}`:''}`);
    /* Live network speed — only shown when the admin is using the
       admin preview to see the app as a student, so a
       slow/odd moment reads correctly as "my connection right now",
       not as a mystery bug. Regular students never see this. */
    const netEl=document.getElementById('d-netspeed');
    if (netEl) { if (App.state._isAdminPreview) { netEl.style.display='block'; NetSpeed.watch('d-netspeed'); } else { netEl.style.display='none'; } }
    const expEl=document.getElementById('d-expiry');
    if(expEl){ const d=_daysLeft(u.expiry); expEl.innerHTML=d>0?`★ Premium — ${d} day${d!==1?'s':''} left`:'⚠ Subscription Expired'; expEl.style.color=d<=7&&d>0?'var(--orange)':d<=0?'var(--red)':''; }
    const uid=u.code||u.username||'anon';
    const all=Store.getScores(uid);
    s('d-done',all.length); s('d-best',all.length?Math.max(...all.map(x=>x.pct))+'%':'—');
    /* v2.9.3: the dim 'locked' look follows the student's real allowed level (it used to be hard-coded on 200L-500L, so a 200L student saw 200L locked and 100L open). */
    document.querySelectorAll('#dash-levels .lvl-btn').forEach(btn=>{ btn.classList.toggle('active',btn.dataset.level===level); const al=App.state.allowedLevel; btn.classList.toggle('locked', al!=='ALL' && btn.dataset.level!==al); });
    ExamCountdown.render();
    this.renderGrid();
  },

  _renderSemSwitch(grid,mode,cur,view) {
    let box=document.getElementById('sem-switch');
    if(!box){ box=document.createElement('div'); box.id='sem-switch'; box.className='sem-switch'; grid.parentNode.insertBefore(box,grid); }
    const open=!!App.state.courseSearchOpen;
    const paid=Sem.bothPaid(App.state.user);
    const chips=mode==='switch'?['First','Second'].map(n=>{ const lock=!paid&&n!==cur; return `<button type="button" class="sem-chip${n===view?' active':''}${lock?' locked':''}" data-sem="${n}" data-lock="${lock?1:0}">${lock?'🔒 ':''}${n} Semester${n===cur?' · current':''}</button>`; }).join(''):'';
    box.innerHTML=chips+`<button type="button" class="sem-search-btn${open?' active':''}" id="sem-search-btn" aria-label="Search courses" aria-expanded="${open}">🔎</button>`;
    box.querySelectorAll('.sem-chip').forEach(b=>b.addEventListener('click',()=>{
      if(b.dataset.lock==='1'){ showToast('Locked 🔐 — this semester is not unlocked for you yet.',2800); return; }
      App.state.semView=b.dataset.sem; this.renderGrid(); }));
    box.querySelector('#sem-search-btn').addEventListener('click',()=>{
      App.state.courseSearchOpen=!App.state.courseSearchOpen;
      if(!App.state.courseSearchOpen) App.state.courseQuery='';
      this.renderGrid();
      if(App.state.courseSearchOpen) document.getElementById('course-search-input')?.focus();
    });
    /* The search bar is built once and kept, so typing never loses focus when the grid redraws. */
    let bar=document.getElementById('course-search');
    if(!bar){
      bar=document.createElement('div'); bar.id='course-search'; bar.className='course-search';
      bar.innerHTML='<span aria-hidden="true">🔎</span><input id="course-search-input" type="search" placeholder="Search course code or title…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search courses"><button type="button" id="course-search-clear" aria-label="Clear search">✕</button>';
      box.parentNode.insertBefore(bar,grid);
      const inp=bar.querySelector('input');
      inp.addEventListener('input',()=>{ App.state.courseQuery=inp.value; this.renderGrid(); });
      bar.querySelector('#course-search-clear').addEventListener('click',()=>{ inp.value=''; App.state.courseQuery=''; this.renderGrid(); inp.focus(); });
    }
    const inp=bar.querySelector('input'); if(inp.value!==(App.state.courseQuery||'')) inp.value=App.state.courseQuery||'';
    bar.style.display=open?'flex':'none';
  },

  /* A–Z by course code, ignoring spaces/hyphens and comparing numbers naturally (ACC 154 < ACC 1100). */
  _codeKey(code) { return String(code||'').toUpperCase().replace(/[\s\-_.]+/g,''); },
  _courseMatches(c,q) {
    const lc=x=>String(x||'').toLowerCase();
    const hay=lc(c.code)+' '+lc(c.name);
    const compact=hay.replace(/[\s\-_.]+/g,'');
    return lc(q).split(/\s+/).filter(Boolean).every(t=>hay.includes(t)||compact.includes(t.replace(/[\s\-_.]+/g,'')));
  },

  renderGrid() {
    const grid=document.getElementById('course-grid'); if(!grid) return;
    const u=App.state.user;
    const uid=u?(u.code||u.username||'anon'):'anon';
    const dept=(u&&u.dept)?u.dept.toUpperCase():'ECN';
    const level=App.state.level||'100L';
    /* Get all live courses: Config.courses + any admin-added courses */
    const liveCourses=AdminPanel.getLiveCourses();
    let allowedCodes=dept==='ALL'?liveCourses.map(c=>c.code):liveCourses.filter(c=>_courseForDept(c,dept)).map(c=>c.code);
    /* Apply per-student overrides set by admin (add extra / remove compulsory) */
    const ov=Store.getCourseOverrides(uid);
    if(ov.add&&ov.add.length)    allowedCodes=[...new Set([...allowedCodes,...ov.add])];
    if(ov.remove&&ov.remove.length) allowedCodes=allowedCodes.filter(c=>!ov.remove.includes(c));
    const semMode=Sem.mode(), semCur=Sem.current();
    const semView=(semMode==='switch'&&App.state.semView&&(Sem.bothPaid(u)||App.state.semView===semCur))?App.state.semView:semCur;
    this._renderSemSwitch(grid,semMode,semCur,semView);
    const collect=views=>{
      const seen=new Set();
      return liveCourses.filter(c=>{
        if(!allowedCodes.includes(c.code)) return false;
        const isOverrideAdd=ov.add&&ov.add.includes(c.code);
        /* Explicitly-assigned extra courses bypass the level filter — that's
           the whole point of assigning a course outside the student's
           current level (e.g. a retake). Default dept-based courses still
           only show for the level being viewed. */
        if(!isOverrideAdd&&_courseLevelFor(c,u)!==level) return false;
        /* Semester filter — courses with no semester set show in both; explicitly assigned extras always show */
        if(!isOverrideAdd&&semMode!=='all'){ const cs=Sem.norm(c.semester); if(cs&&!views.includes(cs)) return false; }
        if(seen.has(c.code)) return false;
        seen.add(c.code); return true;
      });
    };
    const byCode=(a,b)=>this._codeKey(a.code).localeCompare(this._codeKey(b.code),undefined,{numeric:true,sensitivity:'base'});
    const setEl=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v; };
    const viewed=collect([semView]).sort(byCode);
    setEl('d-courses',viewed.length);
    /* Search covers every semester this student is allowed to open (never a locked one). */
    const query=((App.state.courseSearchOpen&&App.state.courseQuery)||'').trim();
    let courses=viewed;
    if(query){
      const views=(semMode==='switch'&&Sem.bothPaid(u))?['First','Second']:[semView];
      courses=collect(views).filter(c=>this._courseMatches(c,query)).sort(byCode);
    }
    if(!courses.length){
      grid.innerHTML=query
        ?`<div class="coming-soon" style="grid-column:1/-1">🔎 No course matches “${_safe(query)}”. Try the course code (e.g. ACC 154) or part of the title.</div>`
        :`<div class="coming-soon" style="grid-column:1/-1">📚 No ${semMode==='all'?'':semView+' Semester '}courses for ${level} in your department yet. Contact admin.</div>`;
      return;
    }
    grid.innerHTML=courses.map(c=>{
      const best=Store.getBestScore(uid,c.code);
      const loaded=DataLoader._mem[c.code];
      const count=loaded?`${(loaded.qbank||[]).length} Qs`:'Tap to open';
      const displayName=c.name||`(${c.code})`;
      const cs=Sem.norm(c.semester);
      const tag=(query&&semMode==='switch'&&cs&&cs!==semView)?` · ${cs==='First'?'1st':'2nd'} Sem`:'';
      return `<div class="c-card" style="--cc:${c.color||'#3B6ED4'};--cib:${c.bg||'rgba(59,110,212,0.12)'}" data-code="${c.code}">
        ${best!==null?`<div class="c-best">Best: ${best}%</div>`:''}
        <div class="c-icon">${c.icon||'📚'}</div>
        <div class="c-code">${c.code}</div>
        <div class="c-name">${displayName}</div>
        <div class="c-foot"><span class="c-meta">${count}${tag}</span><span style="font-size:12px;color:var(--cc)">→</span></div>
      </div>`;
    }).join('');
    grid.querySelectorAll('.c-card').forEach(card=>{
      card.addEventListener('click',()=>CourseScreen.open(card.dataset.code));
    });
  },
};

function set(id,v){ const e=document.getElementById(id); if(e) e.textContent=v; }

/* ═══════════════════════════════════════════════════════
   9. EXAM COUNTDOWN
═══════════════════════════════════════════════════════ */
const ExamCountdown = {
  render() {
    const el=document.getElementById('exam-countdown-bar'); if(!el) return;
    const d=Store.getAdminData();
    if(!d.examDate){ el.style.display='none'; return; }
    const today=new Date(); today.setHours(0,0,0,0);
    const examDay=new Date(d.examDate); examDay.setHours(0,0,0,0);
    const diff=Math.ceil((examDay-today)/86400000);
    if(diff<0){ el.style.display='none'; return; }
    el.style.display='flex';
    const sem=d.semester||'First Semester'; const sess=d.session||'2025/2026';
    if(diff===0){ el.innerHTML=`<span class="cd-icon">🚨</span><span><strong>${sess} ${sem} Exam — TODAY!</strong> Best of luck!</span>`; el.className='exam-countdown-bar danger'; }
    else{ const urgency=diff<=7?'warn':'normal'; el.innerHTML=`<span class="cd-icon">📅</span><span><strong>${sess} ${sem} Exam</strong> — <strong>${diff} day${diff!==1?'s':''}</strong> to go!</span>`; el.className=`exam-countdown-bar ${urgency}`; }
  },
};

/* ═══════════════════════════════════════════════════════
   10. COURSE SCREEN
═══════════════════════════════════════════════════════ */
const CourseScreen = {
  async open(code) {
    const liveCourses=AdminPanel.getLiveCourses();
    const crs=liveCourses.find(c=>c.code===code); if(!crs) return;
    App.state.course=code;
    const setEl=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v||''; };
    setEl('crs-hdr-title',`${crs.icon||'📚'} ${crs.code}`);
    setEl('crs-hdr-sub',crs.name||crs.code);
    setEl('crs-title',crs.name||crs.code);
    const dept=(App.state.user&&App.state.user.dept)?App.state.user.dept.toUpperCase():'ECN';
    setEl('crs-meta',`${_deptInfo(dept).faculty||''} — ${crs.weeks||'?'} Weeks — ${_codeLevel(code)}`); /* re-set below once metadata.semester loads */
    const banner=document.getElementById('crs-banner');
    if(banner) banner.style.background=`linear-gradient(135deg,${crs.color||'#3B6ED4'} 0%,${_hexFade(crs.color||'#3B6ED4',0.7)} 100%)`;
    const pdfBtn=document.getElementById('btn-pdf-summarizer');
    if(pdfBtn) pdfBtn.style.display='flex';
    this.showTab('notes');
    Router.go('s-course');
    const data=await DataLoader.load(code);
    /* Semester badge: prefer this course's own metadata.semester (set
       per-course in the Course Editor JSON) since not every course
       updates on the same semester cycle; fall back to the global
       admin Settings value when a course hasn't specified its own. */
    const semLabel=Sem.label(Sem.ofCourse(crs,data)||Sem.current());
    setEl('crs-meta',`${_deptInfo(dept).faculty||''} — ${crs.weeks||(data&&data.metadata&&data.metadata.weeks)||(data&&Array.isArray(data.notes)&&data.notes.length)||'?'} Weeks — ${_courseLevelFor(crs,App.state.user)}${semLabel?` — ${semLabel}`:''}`);
    this._renderNotes(data);
    this._renderTextbook(data);
    QuizEngine.init(code,data);
    this._sigs={code,...this._sigOf(data)};
  },

  /* ── Quiet live-refresh ───────────────────────────────────────────
     Live-sync used to call open() again, which reset the tab to Notes
     and restarted the quiz. Now a sync event only re-draws the parts
     whose content REALLY changed, keeps open accordions + scroll, and
     never touches a quiz that is running. */
  _sigs:null,
  _sigOf(data){
    const j=v=>{ try{ return JSON.stringify(v||null); }catch(e){ return ''; } };
    return { notes:j(data&&data.notes), textbook:j(data&&data.textbook), qbank:j(data&&data.qbank) };
  },
  _openIds(sel){ return Array.from(document.querySelectorAll(sel+' .acc-item.open')).map(e=>e.id); },
  refreshContent(){
    clearTimeout(this._rfT);
    this._rfT=setTimeout(()=>{ this._refreshNow().catch(()=>{}); },500);
  },
  async _refreshNow(){
    const code=App.state.course;
    if(!code||Router.current!=='s-course'||!this._sigs||this._sigs.code!==code) return;
    const prev=this._sigs, old=DataLoader._mem[code];
    DataLoader.invalidate(code);
    let data; try{ data=await DataLoader.load(code); }catch(e){ if(old) DataLoader._mem[code]=old; return; }
    if(App.state.course!==code||Router.current!=='s-course') return;
    const next=this._sigOf(data);
    const hadContent=prev.notes!=='null'||prev.textbook!=='null'||prev.qbank!=='null';
    const nowEmpty=next.notes==='null'&&next.textbook==='null'&&next.qbank==='null'
      ||(!(data.notes&&data.notes.length)&&!(data.textbook&&data.textbook.length)&&!(data.qbank&&data.qbank.length));
    if(hadContent&&nowEmpty){ if(old) DataLoader._mem[code]=old; return; } /* never blank a page the student is reading */
    const y=window.scrollY;
    let redrew=false;
    if(next.notes!==prev.notes){ this._renderNotes(data,this._openIds('#notes-content')); redrew=true; }
    if(next.textbook!==prev.textbook){ this._renderTextbook(data,this._openIds('#tb-content')); redrew=true; }
    if(redrew) window.scrollTo(0,y);
    if(next.qbank!==prev.qbank){
      const qs=document.getElementById('quiz-start');
      if(!App.state.quiz.active&&qs&&qs.style.display!=='none') QuizEngine.init(code,data); /* start screen only; a running attempt keeps its own questions */
    }
    this._sigs={code,...next};
  },

  showTab(tab) {
    const panes={notes:'pane-notes',textbook:'pane-textbook',quiz:'pane-quiz'};
    const btns={notes:'tb-notes',textbook:'tb-textbook',quiz:'tb-quiz'};
    Object.keys(panes).forEach(t=>{ document.getElementById(panes[t])?.classList.toggle('active',t===tab); document.getElementById(btns[t])?.classList.toggle('active',t===tab); });
    window.scrollTo(0,0);
  },

  goBack() {
    QuizEngine.saveProgress();
    QuizEngine.stopTimer();
    App.state.quiz.active=false; App.state.course=null;
    const pdfBtn=document.getElementById('btn-pdf-summarizer');
    if(pdfBtn) pdfBtn.style.display='none';
    Dashboard.render(); Router.go('s-dash');
  },

  _restoreOpen(el,ids){
    if(!Array.isArray(ids)||!ids.length) return;
    el.querySelectorAll('.acc-item').forEach(e=>e.classList.toggle('open',ids.includes(e.id)));
  },

  _renderNotes(data,keepOpen) {
    const el=document.getElementById('notes-content'); if(!el) return;
    const notes=data.notes||[];
    if(!notes.length){ el.innerHTML=`<div class="coming-soon">📋 Notes not yet uploaded. Check back soon!</div>`; return; }
    el.innerHTML=notes.map((wk,i)=>`
      <div class="acc-item" id="acc${i}">
        <div class="acc-head" data-i="${i}">
          <div class="acc-head-l"><span class="acc-week">${_safe(wk.week||'')}</span><span class="acc-title">${_safe(wk.title||'')}</span></div>
          <span class="acc-arrow">▼</span>
        </div>
        <div class="acc-body">
          ${this._noteBlocks(wk.content||[])}
          <button class="week-quiz-btn" data-week="${i+1}" type="button"
            style="margin-top:14px;width:100%;padding:10px 14px;background:rgba(255,183,3,0.07);border:1.5px solid rgba(255,183,3,0.2);border-radius:8px;color:var(--gold-400,#FFB703);font-family:Sora,sans-serif;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;transition:background 0.2s ease">
            🧠 Quick Check — Week ${i+1} Knowledge Test
          </button>
        </div>
      </div>`).join('');
    el.querySelectorAll('.acc-head').forEach(h=>{ h.addEventListener('click',()=>document.getElementById('acc'+h.dataset.i)?.classList.toggle('open')); });
    document.getElementById('acc0')?.classList.add('open');
    this._restoreOpen(el,keepOpen);
    /* Week quiz buttons — delegated after render */
    el.querySelectorAll('.week-quiz-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        WeekQuiz.open(App.state.course, parseInt(btn.dataset.week));
      });
    });
  },

  _noteBlocks(blocks) {
    return blocks.map(b=>{
      let html='';
      if(b.h)       html+=`<div class="n-h4">${b.h}</div>`;
      if(b.p)       html+=`<p class="n-p">${renderWithImages(b.p)}</p>`;
      if(b.list)    html+=`<ul class="n-ul">${b.list.map(i=>`<li>${renderWithImages(i)}</li>`).join('')}</ul>`;
      if(b.formula) html+=`<div class="n-formula">${_safe(b.formula)}</div>`;
      if(b.example) html+=`<div class="n-example"><div class="n-ex-label">Example: ${_safe(b.example.t||'')}</div><p>${renderWithImages(b.example.b||'')}</p></div>`;
      return html;
    }).join('');
  },

  _renderTextbook(data,keepOpen) {
    const el=document.getElementById('tb-content'); if(!el) return;
    const chapters=data.textbook||[];
    if(!chapters.length){ el.innerHTML=`<div class="coming-soon">📚 Textbook not yet uploaded.</div>`; return; }
    /* Same collapsible accordion pattern as Notes (.acc-item/.acc-head/
       .acc-body — already styled, nothing new to design), so Textbook
       stops reading as one unbroken wall of text. IDs are prefixed
       "tbacc" rather than "acc" since Notes' own accordion items share
       the same DOM at the same time (different tab, not different
       page) and would otherwise collide on id. */
    el.innerHTML=chapters.map((ch,i)=>`
      <div class="acc-item" id="tbacc${i}">
        <div class="acc-head" data-i="${i}">
          <div class="acc-head-l"><span class="acc-title">${_safe(ch.ch||'')}</span></div>
          <span class="acc-arrow">▼</span>
        </div>
        <div class="acc-body">${renderWithImages(ch.body||'')}</div>
      </div>`).join('');
    el.querySelectorAll('.acc-head').forEach(h=>{ h.addEventListener('click',()=>document.getElementById('tbacc'+h.dataset.i)?.classList.toggle('open')); });
    document.getElementById('tbacc0')?.classList.add('open');
    this._restoreOpen(el,keepOpen);
  },
};

/* ═══════════════════════════════════════════════════════
   11. QUIZ ENGINE (fully preserved from v4)
═══════════════════════════════════════════════════════ */
const QuizEngine = {
  OPTS:['A','B','C','D'],

  /* ── Quiz progress is saved on the phone after every tap, per student
     and course, so a refresh, crash, logout or closed tab never loses
     answers. The countdown follows a real deadline timestamp, so time
     keeps running while the student is away. Past-attempt history is
     stored separately (Store.addScore) and is not touched here. ── */
  _QK:'oou_quiz_v1:',
  _uid(){ const u=App.state.user; return u?(u.code||u.username||'anon'):'anon'; },
  _key(code){ return this._QK+this._uid()+':'+code; },
  saveProgress(){
    const q=App.state.quiz;
    if(!q||!q.active||q.submitted||!q.code||!q.pool||!q.pool.length||!q.deadline) return;
    try{
      localStorage.setItem(this._key(q.code),JSON.stringify({v:1,code:q.code,mode:q.mode,deadline:q.deadline,current:q.current,answers:q.answers,flagged:q.flagged,pool:q.pool,saved:Date.now()}));
    }catch(e){}
  },
  clearProgress(code){ try{ localStorage.removeItem(this._key(code||App.state.quiz.code)); }catch(e){} },
  _loadProgress(code){
    try{
      const raw=localStorage.getItem(this._key(code)); if(!raw) return null;
      const s=JSON.parse(raw);
      if(!s||s.v!==1||s.code!==code||!Array.isArray(s.pool)||!s.pool.length||!Array.isArray(s.answers)||s.answers.length!==s.pool.length||!(s.deadline>0)){ this.clearProgress(code); return null; }
      return s;
    }catch(e){ this.clearProgress(code); return null; }
  },
  _resume(s){
    const q=App.state.quiz;
    q.code=s.code; q.pool=s.pool; q.answers=s.answers; q.mode=s.mode||'cbt';
    q.current=Math.min(Math.max(+s.current||0,0),s.pool.length-1);
    q.flagged=(Array.isArray(s.flagged)&&s.flagged.length===s.pool.length)?s.flagged:new Array(s.pool.length).fill(false);
    q.score=0; q.submitted=false; q.active=true; q.deadline=s.deadline;
    q.secondsLeft=Math.max(0,Math.ceil((s.deadline-Date.now())/1000));
    _hide('quiz-start'); _hide('quiz-results'); _show('quiz-engine');
    const eng=document.getElementById('quiz-engine'); if(eng) eng.style.display='block';
    this.renderQ(); this.renderNavigator(); this.startTimer();
  },

  init(code,data) {
    const pool=data.qbank||[];
    this.stopTimer(); App.state.quiz.active=false;
    _show('quiz-start'); _hide('quiz-engine'); _hide('quiz-results');
    const rv=document.getElementById('review-section'); if(rv) rv.style.display='none';
    const $=id=>document.getElementById(id);
    const crs=AdminPanel.getLiveCourses().find(c=>c.code===code)||{};
    if($('qs-title')) $('qs-title').textContent=`${crs.code||code} Practice Quiz`;
    if($('qs-pool'))  $('qs-pool').textContent=pool.length;
    if($('qs-desc'))  $('qs-desc').textContent=pool.length>=Config.questionsPerRound?`${Config.questionsPerRound} questions from ${pool.length}. 20-min timer.`:`All ${pool.length} available questions. 20-min timer.`;
    const uid=App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon';
    const prev=Store.getScoresByCourse(uid,code).slice(0,5);
    const psEl=$('prev-scores');
    if(psEl) psEl.innerHTML=prev.length?prev.map(s=>{const g=_grade(s.pct);return `<div class="ps-row clickable" onclick="QuizEngine.viewPastAttempt('${s.reviewId||''}','${_safe(s.code||code)}','${s.date}',${s.pct})"><span>${_fmtDate(s.date)}</span><span>${s.score}/${s.total} • ${s.pct}%</span><span class="grade-badge ${g}">${g}</span></div>`;}).join(''):'<p class="no-scores">No attempts yet. Start now!</p>';
    const startBtn=$('btn-start-quiz'); if(!startBtn) return;
    startBtn.disabled=!pool.length; startBtn.style.opacity=pool.length?'':'0.4';
    const is300plus=/^[345]/.test(code.replace(/[A-Za-z]+/,''));
    document.getElementById('btn-dual-container')?.remove();
    if(is300plus&&pool.length){
      startBtn.style.display='none';
      const dual=document.createElement('div'); dual.id='btn-dual-container'; dual.style.cssText='display:flex;gap:12px;margin-top:16px;width:100%;';
      dual.innerHTML=`<button id="btn-start-cbt" style="flex:1;background:#3B6ED4;padding:12px;border-radius:8px;color:#fff;font-weight:700;font-family:Sora,sans-serif;cursor:pointer;border:none;">🎯 CBT Mode</button><button id="btn-start-theory" style="flex:1;background:#E9A915;padding:12px;border-radius:8px;color:#fff;font-weight:700;font-family:Sora,sans-serif;cursor:pointer;border:none;">✍️ Theory Mode</button>`;
      startBtn.parentNode.insertBefore(dual,startBtn.nextSibling);
      $('btn-start-cbt').onclick=()=>{App.state.quiz.mode='cbt';this.start(code,pool);};
      $('btn-start-theory').onclick=()=>{App.state.quiz.mode='theory';this.start(code,pool);};
    } else { startBtn.style.display='block'; App.state.quiz.mode='cbt'; startBtn.onclick=()=>this.start(code,pool); }
    $('btn-next')&&($('btn-next').onclick=()=>this.nextQ());
    $('btn-prev')&&($('btn-prev').onclick=()=>this.prevQ());
    $('btn-retake')&&($('btn-retake').onclick=()=>this.retake());
    $('btn-review')&&($('btn-review').onclick=()=>this.toggleReview());
    $('to-retry')&&($('to-retry').onclick=()=>this.retake());
    $('to-score')&&($('to-score').onclick=()=>this.closeTimeout());
    /* Restore an unfinished attempt (if the clock hasn't run out). */
    const saved=this._loadProgress(code);
    if(saved){
      if(saved.deadline-Date.now()<=0){
        this.clearProgress(code);
        showToast('⏱ Your last quiz ran out of time while you were away. Start a fresh one when you are ready.',5000);
      } else { this._resume(saved); }
    }
  },
  start(code,pool){
    const q=App.state.quiz;
    const userDept=(App.state.user&&App.state.user.dept)?App.state.user.dept.toUpperCase():'';
    /* Build dept-aware pool:
       - General questions (no dept tag or dept includes userDept): everyone gets these
       - Dept-specific questions (dept tag NOT including userDept): excluded
       - Hard questions: placed in second half */
    const general=pool.filter(item=>{
      if(!item.dept||!item.dept.length) return true; /* no dept restriction */
      return item.dept.includes(userDept); /* includes user's dept or universal */
    });
    /* Separate hard from normal for ordering */
    const normal=_shuffle(general.filter(item=>item.difficulty!=='hard'));
    const hard  =_shuffle(general.filter(item=>item.difficulty==='hard'));
    /* Normal fill first half, hard fill second half */
    const halfN=Math.ceil(Config.questionsPerRound*0.65);
    const halfH=Config.questionsPerRound-halfN;
    const selected=[
      ...normal.slice(0,halfN),
      ...hard.slice(0,halfH),
      ...normal.slice(halfN,halfN+(Config.questionsPerRound-Math.min(normal.length,halfN)-Math.min(hard.length,halfH))),
    ].slice(0,Config.questionsPerRound);
    /* Fallback if not enough questions */
    const finalPool=selected.length>=4?selected:_shuffle(general).slice(0,Config.questionsPerRound);
    /* Clear any shuffle cache left on these question objects from a
       previous attempt (same qbank items get reused across attempts)
       so each new attempt gets a genuinely fresh shuffle, not whatever
       order was left over from last time. */
    finalPool.forEach(item => { delete item._shuffledOpts; delete item._shuffledAns; });
    q.code=code; q.pool=finalPool; q.current=0; q.score=0;
    q.answers=new Array(finalPool.length).fill(null); q.secondsLeft=Config.quizTime; q.deadline=Date.now()+Config.quizTime*1000; q.active=true; q.mode=q.mode||'cbt';
    q.flagged=new Array(finalPool.length).fill(false);
    q.submitted=false;
    _hide('quiz-start'); _hide('quiz-results'); _show('quiz-engine'); document.getElementById('quiz-engine').style.display='block';
    this.renderQ(); this.renderNavigator(); this.startTimer();
    this.saveProgress();
  },
  renderQ(){
    const q=App.state.quiz; const item=q.pool[q.current]; const $=id=>document.getElementById(id);
    if($('q-counter')) $('q-counter').textContent=`Q ${q.current+1} / ${q.pool.length}`;
    if($('q-pb'))      $('q-pb').style.width=(q.current/q.pool.length*100)+'%';
    if(!q.flagged) q.flagged=new Array(q.pool.length).fill(false);
    const flagBtn=$('btn-flag-q');
    if(flagBtn){
      if(q.mode==='theory'){ flagBtn.style.display='none'; }
      else{
        flagBtn.style.display='inline-block';
        const isFlagged=!!q.flagged[q.current];
        flagBtn.textContent=isFlagged?'🚩 Flagged':'🚩 Flag';
        flagBtn.style.background=isFlagged?'rgba(255,159,10,0.18)':'none';
        flagBtn.style.color=isFlagged?'#FF9F0A':'rgba(255,159,10,0.85)';
        flagBtn.onclick=()=>this.toggleFlag();
      }
    }
    const isResearch=item.type==='research';
    const isDeptQ=item.dept&&item.dept.length;
    if($('q-text')) $('q-text').innerHTML=
      (isResearch?'<span style="display:inline-block;padding:2px 8px;border-radius:12px;background:rgba(123,47,190,0.15);color:#B57BFF;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px">🔬 Broader Scope</span><br>':'')+
      renderWithImages((item.q||'').replace(/\n/g,'<br>'));
    const fb=$('q-feedback'); if(fb){fb.style.display='none';fb.className='q-feedback';fb.innerHTML='';}
    const nb=$('btn-next'), pb=$('btn-prev');
    if(q.mode==='theory'){ if(nb) nb.style.display='none'; if(pb) pb.style.display='none'; }
    else {
      if(nb){ nb.textContent='Next →'; nb.style.display='inline-flex'; nb.disabled=q.current>=q.pool.length-1; }
      if(pb){ pb.style.display='inline-flex'; pb.disabled=q.current<=0; }
    }
    const ti=$('theory-input-container'); if(ti){ti.style.display='none';ti.classList.remove('visible');}
    const optsEl=$('q-options'); if(!optsEl) return;
    if(q.mode==='theory'){
      /* Replace old theory container with proper keyword-scoring UI */
      optsEl.innerHTML=`
        <div style="margin-bottom:10px">
          <div style="font-size:11px;color:var(--text-300);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;font-weight:700">Your Answer:</div>
          <textarea id="theory-ta" class="theory-answer-area" placeholder="Write your answer here. Be as detailed as possible — cover definitions, examples, and key concepts…" rows="5"></textarea>
        </div>
        <button id="theory-submit-btn" type="button" style="width:100%;padding:12px;background:linear-gradient(135deg,var(--gold-500,#FFB703),var(--gold-400,#E9A915));color:#1a0a00;border:none;border-radius:10px;font-family:Sora,sans-serif;font-weight:800;font-size:14px;cursor:pointer;opacity:0.4" disabled>
          ✓ Submit & Get Score
        </button>`;
      const ta=optsEl.querySelector('#theory-ta');
      const sb=optsEl.querySelector('#theory-submit-btn');
      ta?.addEventListener('input',()=>{ if(sb) sb.disabled=!ta.value.trim(); if(sb) sb.style.opacity=ta.value.trim()?'1':'0.4'; });
      if(sb) sb.onclick=()=>{
        /* Copy value to legacy element if exists, then evaluate */
        const legacy=document.getElementById('user-theory-textarea');
        if(legacy) legacy.value=ta?.value||'';
        /* Inline evaluate */
        const q2=App.state.quiz; const item=q2.pool[q2.current];
        const studentText=ta?.value||'';
        if(ta) ta.disabled=true; sb.style.display='none';
        const result=QuizEngine._scoreTheory(studentText,item);
        const passed=result.score>=5;
        q2.answers[q2.current]={chosen:-1,correct:passed,isTheory:true,score:result.score};
        if(passed) q2.score++;
        QuizEngine.saveProgress();
        const fb=document.getElementById('q-feedback'); if(!fb) return;
        fb.className='q-feedback '+(passed?'correct-fb':'wrong-fb');
        const hitChips=result.hits.map(k=>`<span class="theory-kw-chip hit">✓ ${k}</span>`).join('');
        const missChips=result.misses.slice(0,8).map(k=>`<span class="theory-kw-chip miss">✗ ${k}</span>`).join('');
        fb.innerHTML=`<div class="theory-score-card">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
            <div class="theory-score-num" style="color:${passed?'#00D68F':'#FF4757'}">${result.score}/10</div>
            <div><div style="font-weight:700;font-size:14px">${passed?'✅ Good Answer':'⚠ Needs More Depth'}</div>
            <div style="font-size:11px;opacity:0.6">You covered ${result.hits.length}/${result.keywords.length} key concepts</div></div>
          </div>
          ${hitChips?`<div style="margin-bottom:8px"><div style="font-size:10px;opacity:0.5;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:5px;font-weight:700">You covered:</div>${hitChips}</div>`:''}
          ${missChips?`<div style="margin-bottom:10px"><div style="font-size:10px;opacity:0.5;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:5px;font-weight:700">Missed concepts:</div>${missChips}</div>`:''}
          <div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:10px;margin-top:4px">
            <div style="font-size:11px;opacity:0.5;font-weight:700;margin-bottom:5px">📝 Model Answer:</div>
            <div style="font-size:13px;opacity:0.8;line-height:1.65">${item.why||''}</div>
          </div></div>`;
        fb.style.display='block';
        const nb=document.getElementById('btn-next'); if(nb){nb.textContent=q2.current===q2.pool.length-1?'See Results ✓':'Next →';nb.style.display='inline-flex';nb.disabled=false;}
      };
    } else {
      /* CBT submit-mode: show selected state, not marked state */
      const prevAnswer=q.answers[q.current];
      const prevChosen=prevAnswer&&!prevAnswer.isTheory?prevAnswer.chosen:-1;
      /* Shuffle options ONCE per question per attempt, cached on the
         item — not re-shuffled on every render. Re-shuffling on every
         visit was a real scoring bug: a student's previously-recorded
         "chosen" answer is a POSITION index, valid only for the
         shuffle order that was on screen when they clicked. Revisiting
         a question (without re-clicking) used to silently re-shuffle
         it, so by submit time item._shuffledAns no longer matched the
         position they'd actually picked — correct answers could score
         as wrong. Caching the shuffle fixes that; QuizEngine.init
         clears this cache at the start of every new attempt so
         questions still get a fresh order attempt to attempt. */
      const shuffled = item._shuffledOpts ? {opts:item._shuffledOpts, ans:item._shuffledAns} : this._shuffleOpts(item);
      optsEl.innerHTML=shuffled.opts.map((opt,i)=>`<button class="q-opt${i===prevChosen?' q-opt-selected':''}" data-i="${i}" type="button"><span class="opt-letter">${this.OPTS[i]}</span><span>${opt}</span></button>`).join('');
      item._shuffledAns=shuffled.ans; item._shuffledOpts=shuffled.opts;
      optsEl.querySelectorAll('.q-opt').forEach(btn=>{
        btn.addEventListener('click',()=>{
          if(!q.active||q.submitted) return;
          const chosen=+btn.dataset.i;
          /* Record selection WITHOUT marking — can change mind */
          /* Store chosen index in shuffled space */
          q.answers[q.current]={chosen,correct:false,isTheory:false,pending:true};
          this.saveProgress();
          optsEl.querySelectorAll('.q-opt').forEach(b=>b.classList.remove('q-opt-selected'));
          btn.classList.add('q-opt-selected');
          this.renderNavigator(); /* update grid dot */
          this._updateSubmitBtn();
          /* Auto-advance to next unanswered after brief pause */
          setTimeout(()=>{
            const next=this._nextUnanswered(q.current+1);
            if(next!==-1){ q.current=next; this.renderQ(); this.renderNavigator(); this.saveProgress(); }
          },320);
        });
      });
    }
  },

  _shuffleOpts(item){
    /* Shuffle options and remap answer index(es) for this render */
    const orig=item.opts||[];
    if(!orig.length) return {opts:[],ans:[]};
    /* Build index map: [0,1,2,3] shuffled */
    const idxMap=orig.map((_,i)=>i);
    /* Fisher-Yates on idxMap */
    for(let i=idxMap.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [idxMap[i],idxMap[j]]=[idxMap[j],idxMap[i]];
    }
    const shuffledOpts=idxMap.map(i=>orig[i]);
    /* Build reverse map: original index → new position */
    const reverseMap={};
    idxMap.forEach((origIdx,newPos)=>{ reverseMap[origIdx]=newPos; });
    /* Remap answer(s) */
    const origAns=Array.isArray(item.ans)?item.ans:[item.ans];
    const newAns=origAns.map(a=>reverseMap[a]).filter(a=>a!==undefined);
    return {opts:shuffledOpts,ans:newAns};
  },

  _nextUnanswered(from){
    const q=App.state.quiz;
    for(let i=from;i<q.pool.length;i++){ if(!q.answers[i]||q.answers[i].chosen===-1) return i; }
    for(let i=0;i<from;i++){           if(!q.answers[i]||q.answers[i].chosen===-1) return i; }
    return -1; /* all answered */
  },

  renderNavigator(){
    const nav=document.getElementById('quiz-navigator');
    const grid=document.getElementById('qn-grid');
    const subBtn=document.getElementById('btn-submit-quiz');
    const q=App.state.quiz;
    if(q.mode==='theory'){
      if(nav) nav.style.display='none';
      if(subBtn) subBtn.style.display='none';
      return;
    }
    /* Show navigator + submit */
    if(nav) nav.style.display='block';
    if(subBtn) subBtn.style.display='block';
    if(!grid) return;
    if(!q.flagged) q.flagged=new Array(q.pool.length).fill(false);

    const legendHtml = `<div class="qn-legend"><span><i class="lg-a"></i>Answered</span><span><i class="lg-f"></i>Flagged</span><span><i class="lg-u"></i>Unanswered</span></div>`;

    /* All questions render at once: 5 rounded pills per row (Design 3), status dot on the
       corner, legend on the right. */
    grid.innerHTML=`<div class="qn-wrap"><div class="qn-grid">`+q.pool.map((_,i)=>{
      const ans=q.answers[i];
      const answered=ans&&ans.chosen!==-1;
      const flagged=!!q.flagged[i];
      const isCurrent=i===q.current;
      let cls='qn-btn';
      if(flagged) cls+=' qn-flagged';
      else if(answered) cls+=' qn-answered';
      if(isCurrent) cls+=' qn-current';
      const state=flagged?'flagged':(answered?'answered':'unanswered');
      return `<button class="${cls}" data-qi="${i}" type="button" aria-label="Question ${i+1}, ${state}">${i+1}</button>`;
    }).join('')+`</div>`+legendHtml+`</div>`;

    grid.querySelectorAll('.qn-btn').forEach(btn=>{
      btn.addEventListener('click',()=>{
        if(!q.active||q.submitted) return;
        q.current=+btn.dataset.qi;
        this.renderQ();
        this.renderNavigator();
        this.saveProgress();
      });
    });

    /* Update submit button text */
    const answered=q.answers.filter(a=>a&&a.chosen!==-1).length;
    const total=q.pool.length;
    if(subBtn){
      subBtn.textContent=`Submit Quiz (${answered}/${total} answered)`;
      subBtn.disabled=answered===0;
      subBtn.style.opacity=answered===0?'0.45':'1';
    }
  },

  _updateSubmitBtn(){
    const q=App.state.quiz;
    const answered=q.answers.filter(a=>a&&a.chosen!==-1).length;
    const btn=document.getElementById('btn-submit-quiz'); if(!btn) return;
    btn.textContent=`Submit Quiz (${answered}/${q.pool.length} answered)`;
    btn.disabled=answered===0;
    btn.style.opacity=answered===0?'0.4':'1';
  },

  confirmSubmit(){
    const q=App.state.quiz;
    if(q.submitted||!q.active) return;
    const answered=q.answers.filter(a=>a&&a.chosen!==-1).length;
    const unanswered=q.pool.length-answered;
    if(unanswered>0){
      const ok=confirm(`You have ${unanswered} unanswered question${unanswered>1?'s':''}. Submit anyway?`);
      if(!ok) return;
    }
    this.stopTimer();
    q.submitted=true; q.active=false;
    this.clearProgress(q.code);
    /* Hide submit button immediately */
    const subBtn=document.getElementById('btn-submit-quiz');
    if(subBtn) subBtn.style.display='none';
    const nextBtn=document.getElementById('btn-next');
    if(nextBtn) nextBtn.style.display='none';
    const prevBtn=document.getElementById('btn-prev'); if(prevBtn) prevBtn.style.display='none';
    /* Start marking animation then show results */
    this._markingAnimation(()=>this.submitAll());
  },

  _markingAnimation(cb){
    const overlay=document.getElementById('marking-overlay');
    const bar=document.getElementById('marking-bar');
    const label=document.getElementById('marking-label');
    const sub=document.getElementById('marking-sub');
    if(!overlay){ cb(); return; }
    overlay.style.display='flex';
    const msgs=[
      [0,'Marking your answers…','Checking each response…'],
      [35,'Calculating scores…','Tallying correct answers…'],
      [65,'Almost done…','Preparing your results…'],
      [90,'Finalising…','One moment…'],
    ];
    let pct=0;
    const DURATION=3500; /* 3.5s — well under 5s limit */
    const start=Date.now();
    const tick=()=>{
      const elapsed=Date.now()-start;
      pct=Math.min(95,Math.round((elapsed/DURATION)*100));
      if(bar) bar.style.width=pct+'%';
      /* Update message at thresholds */
      const m=msgs.filter(x=>x[0]<=pct).pop();
      if(m){ if(label) label.textContent=m[1]; if(sub) sub.textContent=m[2]; }
      if(elapsed<DURATION){ requestAnimationFrame(tick); }
      else {
        if(bar) bar.style.width='100%';
        if(label) label.textContent='Done! ✓';
        setTimeout(()=>{ overlay.style.display='none'; cb(); },400);
      }
    };
    requestAnimationFrame(tick);
  },

  submitAll(){
    const q=App.state.quiz;
    /* Mark all answers */
    q.score=0;
    q.pool.forEach((item,i)=>{
      const ans=q.answers[i]||{chosen:-1};
      if(ans.chosen===-1){ q.answers[i]={chosen:-1,correct:false,isTheory:false}; return; }
      /* Use shuffled answer mapping if available */
      const correct=Array.isArray(item._shuffledAns)?item._shuffledAns
                   :(item._shuffledAns!==undefined?[item._shuffledAns]
                   :(Array.isArray(item.ans)?item.ans:[item.ans]));
      const isRight=correct.includes(ans.chosen);
      q.answers[i]={...ans,correct:isRight,pending:false};
      if(isRight) q.score++;
    });
    this.end();
  },

  _markCurrentQuestion(){
    /* Called during review — not needed in submit-all mode */
  },
  _extractKeywords(text){
    if(!text) return [];
    /* Clean and extract meaningful words (4+ chars, no common stopwords) */
    const stop=new Set(['that','this','with','from','have','will','been','they','their','which','when','what','were','also','into','each','some','more','than','then','these','those','such','very','just','both','only','over','before','after','about','above','other','most','many','well','even','back','still','through','while','where']);
    return text.toLowerCase()
      .replace(/[^a-z0-9\s]/g,' ')
      .split(/\s+/)
      .filter(w=>w.length>=4&&!stop.has(w))
      .filter((w,i,a)=>a.indexOf(w)===i); /* unique */
  },

  _scoreTheory(studentText, item){
    const keywords = item.keywords || this._extractKeywords(item.why);
    if(!keywords.length) return { score:5, total:10, hits:[], misses:[] };
    const norm = studentText.toLowerCase().replace(/[^a-z0-9\s]/g,' ');
    const hits=[]; const misses=[];
    keywords.forEach(kw=>{
      const rx=new RegExp('\\b'+kw.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
      if(rx.test(norm)) hits.push(kw); else misses.push(kw);
    });
    const score=Math.round((hits.length/keywords.length)*10);
    return {score,total:10,hits,misses,keywords};
  },

  evaluateTheoryResponse(){
    const q=App.state.quiz; const item=q.pool[q.current]; const $=id=>document.getElementById(id);
    const ta=$('user-theory-textarea'); if(!ta||!ta.value.trim()){ showToast('⚠ Write your answer first.',2000); return; }
    const studentText=ta.value;
    ta.disabled=true;
    const sb=$('submit-btn'); if(sb) sb.style.display='none';
    /* Keyword scoring */
    const result=this._scoreTheory(studentText,item);
    const passed=result.score>=5;
    q.answers[q.current]={chosen:-1,correct:passed,isTheory:true,score:result.score};
    if(passed) q.score++;
    const fb=$('q-feedback'); if(!fb) return;
    fb.className='q-feedback '+(passed?'correct-fb':'wrong-fb');
    const hitChips=result.hits.map(k=>`<span class="theory-kw-chip hit">✓ ${k}</span>`).join('');
    const missChips=result.misses.slice(0,8).map(k=>`<span class="theory-kw-chip miss">✗ ${k}</span>`).join('');
    fb.innerHTML=`
      <div class="theory-score-card">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
          <div class="theory-score-num" style="color:${passed?'var(--c-green,#00D68F)':'var(--c-red,#FF4757)'}">${result.score}/10</div>
          <div>
            <div style="font-weight:700;font-size:14px">${passed?'✅ Good Answer':'⚠ Needs More Depth'}</div>
            <div style="font-size:11px;color:var(--text-300)">You covered ${result.hits.length} of ${result.keywords.length} key concepts</div>
          </div>
        </div>
        ${hitChips?`<div style="margin-bottom:8px"><div style="font-size:10px;color:var(--text-300);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:5px;font-weight:700">You covered:</div>${hitChips}</div>`:''}
        ${missChips?`<div style="margin-bottom:10px"><div style="font-size:10px;color:var(--text-300);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:5px;font-weight:700">You missed:</div>${missChips}</div>`:''}
        <div style="border-top:1px solid var(--glass-border,rgba(255,255,255,0.08));padding-top:10px;margin-top:4px">
          <div style="font-size:11px;color:var(--text-300);font-weight:700;margin-bottom:5px">📝 Model Answer:</div>
          <div style="font-size:13px;color:var(--text-200);line-height:1.65">${item.why||''}</div>
        </div>
      </div>`;
    fb.style.display='block';
    const nb=$('btn-next'); if(nb){nb.textContent=q.current===q.pool.length-1?'See Results ✓':'Next →';nb.style.display='inline-flex';nb.disabled=false;}
  },
  toggleFlag(){
    const q=App.state.quiz; if(!q.active||q.submitted) return;
    if(!q.flagged) q.flagged=new Array(q.pool.length).fill(false);
    q.flagged[q.current]=!q.flagged[q.current];
    this.renderQ(); this.renderNavigator();
    this.saveProgress();
  },
  prevQ(){ const q=App.state.quiz; if(!q.active||q.submitted||q.current<=0) return; q.current--; this.renderQ(); this.renderNavigator(); this.saveProgress(); window.scrollTo(0,0); },
  nextQ(){ const q=App.state.quiz; if(q.current<q.pool.length-1){q.current++;this.renderQ();this.renderNavigator();this.saveProgress();window.scrollTo(0,0);}else if(q.mode!=='cbt') this.end(); },
  startTimer(){
    this.stopTimer();
    const q=App.state.quiz;
    if(!q.deadline) q.deadline=Date.now()+q.secondsLeft*1000;
    if(!this._lifecycleBound){
      this._lifecycleBound=true;
      document.addEventListener('visibilitychange',()=>{
        if(document.visibilityState==='hidden') this.saveProgress();
        else if(App.state.quiz.active) this._tick();
      });
      window.addEventListener('pagehide',()=>this.saveProgress());
    }
    this._tick();
    if(App.state.quiz.active) q._timerRef=setInterval(()=>this._tick(),1000);
  },
  _tick(){
    const q=App.state.quiz;
    if(!q.active){ this.stopTimer(); return; }
    q.secondsLeft=Math.max(0,Math.ceil((q.deadline-Date.now())/1000));
    this._updateTimer();
    if(q.secondsLeft<=0){
      this.stopTimer(); q.active=false;
      q.answers.forEach((a,i)=>{ if(!a) q.answers[i]={chosen:-1,correct:false}; });
      q.score=q.answers.filter(a=>a?.correct).length;
      this.clearProgress(q.code);
      this._showTimeoutOverlay();
    }
  },
  stopTimer(){ if(App.state.quiz._timerRef){clearInterval(App.state.quiz._timerRef);App.state.quiz._timerRef=null;} },
  _updateTimer(){
    const pill=document.getElementById('timer-pill'); if(!pill) return;
    const s=App.state.quiz.secondsLeft; const m=Math.floor(s/60),sec=s%60;
    pill.textContent=`⏱ ${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
    pill.className='timer-badge'+(s<=Config.dangerAt?' danger':s<=Config.warnAt?' warn':'');
  },
  _showTimeoutOverlay(){
    const ov=document.getElementById('timeout-overlay'); const msg=document.getElementById('to-msg');
    const q=App.state.quiz; const answered=q.answers.filter(a=>a?.chosen!==undefined&&a.chosen>=0).length;
    if(msg) msg.textContent=`Time's up! You answered ${answered} of ${q.pool.length}. Score: ${q.score}.`;
    if(ov) ov.classList.add('open');
  },
  closeTimeout(){ document.getElementById('timeout-overlay')?.classList.remove('open'); this.end(); },
  end(){
    this.stopTimer(); App.state.quiz.active=false;
    this.clearProgress(App.state.quiz.code);
    const q=App.state.quiz; const total=q.pool.length;
    const score=q.answers.filter(a=>a?.correct).length; const pct=total?Math.round(score/total*100):0; const g=_grade(pct);
    const uid=App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon';
    /* Snapshot the full per-question review NOW, while item/answers are
       still in memory, and save it under its own ID (see Store.
       saveQuizReview) — this is what makes a past attempt in "Previous
       Attempts" clickable into an actual detailed record afterward,
       not just the aggregate score. */
    const reviewId = `${uid}_${Date.now()}_${Math.random().toString(36).slice(2,6)}`;
    const reviewQuestions = q.pool.map((item,i)=>this._normalizeReviewQ(item, q.answers[i]));
    Store.saveQuizReview(reviewId, { code:q.code, date:new Date().toISOString(), score, total, pct, grade:g, questions:reviewQuestions });
    Store.addScore(uid,{code:q.code,score,total,pct,grade:g,date:new Date().toISOString(),reviewId});
    _hide('quiz-engine');_hide('quiz-start');_show('quiz-results');document.getElementById('quiz-results').style.display='block';
    const $=id=>document.getElementById(id);
    if($('res-score')) $('res-score').textContent=score;
    if($('res-den'))   $('res-den').textContent='/ '+total;
    const rg=$('res-grade'); if(rg){rg.textContent=g;rg.style.color=_gradeColor(g);}
    if($('res-msg')) $('res-msg').textContent=_gradeMsg(g);
    const rv=$('review-section'); if(rv) rv.style.display='none';
    window.scrollTo(0,0); Dashboard.renderGrid();
    /* Share score button */
    const shareBtn = document.getElementById('btn-share-score');
    if (shareBtn) {
      shareBtn.style.setProperty('display','flex','important');
      shareBtn.onclick = () => {
        const crs = AdminPanel.getLiveCourses().find(c=>c.code===q.code);
        const name = crs ? crs.name : q.code;
        const msg = encodeURIComponent(`🎯 Just scored ${pct}% on ${q.code} (${name}) on OOU Study Pro!\nGrade: ${g} — ${score}/${total} correct 🔥\nStudy smarter → precious-examprep.netlify.app`);
        window.open(`https://wa.me/?text=${msg}`,'_blank','noopener,noreferrer');
      };
    }
  },
  retake(){
    document.getElementById('timeout-overlay')?.classList.remove('open');
    this.stopTimer(); App.state.quiz.active=false;
    _hide('quiz-results');_hide('quiz-engine');
    if(App.state.course) DataLoader.load(App.state.course).then(data=>{_show('quiz-start');this.init(App.state.course,data);});
    window.scrollTo(0,0);
  },
  /* Turns one raw pool item + its answer record into a flat, storage-
     ready shape — used both to persist a completed attempt (end(),
     above) and to render the live post-quiz review (toggleReview(),
     below), so the two never drift apart. */
  _normalizeReviewQ(item, ans) {
    ans = ans || {};
    const chosen=(ans.chosen!==undefined&&ans.chosen>=0)?ans.chosen:-1;
    if (ans.isTheory) return { q:item.q, isTheory:true, chosen, correct:!!ans.correct, why:item.why||'' };
    const dispOpts=item._shuffledOpts||item.opts||[];
    const dispAns=item._shuffledAns!==undefined
      ?(Array.isArray(item._shuffledAns)?item._shuffledAns:[item._shuffledAns])
      :(Array.isArray(item.ans)?item.ans:[item.ans]);
    return { q:item.q, isTheory:false, chosen, correct:!!ans.correct, why:item.why||'', opts:dispOpts, ans:dispAns };
  },
  /* Renders one already-normalized question into the same review-item
     markup used by both the live post-quiz review and the past-
     attempt modal. */
  _reviewItemHtml(nq, i) {
    if (nq.isTheory) return `<div class="rev-item"><div class="rev-q">Q${i+1}. ${renderWithImages(nq.q)}</div><div class="rev-line">${nq.correct?'✅':'❌'} <span><strong>Self-Evaluation:</strong> ${nq.correct?'Criteria satisfied':'Needs review'}</span></div><div class="rev-why"><strong>Model Answer:</strong> ${renderWithImages(nq.why||'')}</div></div>`;
    const corrText=nq.ans.map(ci=>this.OPTS[ci]+'. '+(nq.opts[ci]||'')).join(' OR ');
    const yourText=nq.chosen>=0?this.OPTS[nq.chosen]+'. '+(nq.opts[nq.chosen]||''):'Not answered';
    return `<div class="rev-item"><div class="rev-q">Q${i+1}. ${renderWithImages(nq.q)}</div><div class="rev-line">${nq.correct?'✅':'❌'} <span><strong>Your answer:</strong> ${yourText}</span></div>${!nq.correct&&nq.chosen>=0?`<div class="rev-line">✅ <span><strong>Correct:</strong> ${corrText}</span></div>`:''}<div class="rev-why"><strong>Explanation:</strong> ${renderWithImages(nq.why||'')}</div>
      <button class="explain-more-btn" data-qi="${i}" type="button" style="margin-top:10px;padding:7px 13px;background:rgba(107,143,113,0.1);border:1.5px solid rgba(107,143,113,0.3);border-radius:8px;color:#8FB996;font-family:Sora,sans-serif;font-size:11.5px;font-weight:700;cursor:pointer">✨ Explain More</button>
      <div class="explain-more-out" id="explain-more-${i}"></div>
    </div>`;
  },
  toggleReview(){
    const section=document.getElementById('review-section'); const btn=document.getElementById('btn-review');
    if(!section) return;
    if(section.style.display==='block'){section.style.display='none';if(btn) btn.textContent='👁 Review';return;}
    const list=document.getElementById('review-list');
    if(list){
      const q=App.state.quiz;
      list.innerHTML=q.pool.map((item,i)=>this._reviewItemHtml(this._normalizeReviewQ(item, q.answers[i]), i)).join('');
    }
    section.style.display='block'; if(btn) btn.textContent='▲ Hide Review';
  },
  /* ── Past Attempts — "Previous Attempts" rows are now clickable ──
     Opens a standalone modal fed entirely from the stored review
     snapshot (Store.getQuizReview), independent of live quiz state —
     unlike toggleReview() above, this can be opened from the
     quiz-start screen for ANY past attempt, not just the one just
     taken. */
  async viewPastAttempt(reviewId, code, date, pct) {
    const modal=document.getElementById('past-attempt-modal'); if(!modal) return;
    const listEl=document.getElementById('pa-review-list');
    const crs=AdminPanel.getLiveCourses().find(c=>c.code===code)||{};
    const titleEl=document.getElementById('pa-title'); if(titleEl) titleEl.textContent=`${code} — ${crs.name||code}`;
    const subEl=document.getElementById('pa-subtitle'); if(subEl) subEl.textContent=`${_fmtDate(date)} • ${pct}%`;
    if(listEl) listEl.innerHTML='<p style="text-align:center;color:var(--text-300);padding:24px 10px">Loading…</p>';
    modal.classList.add('open'); document.body.style.overflow='hidden';
    if (!reviewId) {
      if(listEl) listEl.innerHTML='<p style="text-align:center;color:var(--text-300);padding:24px 10px">Detailed record not available for this attempt — it was recorded before this feature was added.</p>';
      return;
    }
    const data = await Store.getQuizReview(reviewId);
    if (!data || !Array.isArray(data.questions) || !data.questions.length) {
      if(listEl) listEl.innerHTML='<p style="text-align:center;color:var(--text-300);padding:24px 10px">Detailed record not available for this attempt.</p>';
      return;
    }
    if(listEl) listEl.innerHTML=data.questions.map((nq,i)=>this._reviewItemHtml(nq,i)).join('');
  },
  closePastAttempt(){
    document.getElementById('past-attempt-modal')?.classList.remove('open');
    document.body.style.overflow='';
  },
};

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

/* ═══════════════════════════════════════════════════════
   14. BUG REPORT
═══════════════════════════════════════════════════════ */
const BugReport = {
  open(){
    const m=document.getElementById('bug-modal'); if(m){m.classList.add('open');document.body.style.overflow='hidden';}
    const u=App.state.user;
    const info=document.getElementById('bug-student-info');
    if(info) info.textContent=u?`${u.name} | ${u.dept||''} | ${App.state.level||''}`:'Not logged in';
    const inp=document.getElementById('bug-desc'); if(inp) inp.value='';
  },
  close(){ const m=document.getElementById('bug-modal'); if(m){m.classList.remove('open');document.body.style.overflow='';} },
  send(){
    const u=App.state.user;
    const desc=(document.getElementById('bug-desc')?.value||'').trim();
    if(!desc){showToast('⚠ Describe the issue first.',2500);return;}
    const msg=encodeURIComponent(`🐛 OOU Study Pro — Bug Report\nStudent: ${u?u.name:'Unknown'}\nDepartment: ${u?(u.dept||''):'—'} | Level: ${App.state.level||'—'}\nIssue: ${desc}`);
    window.open(`https://wa.me/${Config.bugReportWA}?text=${msg}`,'_blank','noopener,noreferrer');
    this.close(); showToast('✓ Opening WhatsApp…');
  },
};

/* Missing course/notes submission — visible before AND after login.
   No backend: lands in localStorage under the same key admin.js reads
   on its Submissions tab, so it syncs there like everything else. */
const SubmissionForm = {
  open(){
    const m=document.getElementById('submission-modal'); if(m){m.classList.add('open');document.body.style.overflow='hidden';}
    const u=App.state.user;
    const codeInp=document.getElementById('sub-code'), nameInp=document.getElementById('sub-name'), deptInp=document.getElementById('sub-dept');
    if(u){
      if(codeInp) codeInp.value=u.code||'';
      if(nameInp) nameInp.value=u.name||'';
      if(deptInp) deptInp.value=u.dept||'';
    } else {
      if(codeInp) codeInp.value='';
      if(nameInp) nameInp.value='';
      if(deptInp) deptInp.value='';
    }
    const fac=document.getElementById('sub-faculty'); if(fac) fac.value='';
    const det=document.getElementById('sub-details'); if(det) det.value='';
    const pdfInp=document.getElementById('sub-pdf'); if(pdfInp) pdfInp.value='';
    const pdfLbl=document.getElementById('sub-pdf-label'); if(pdfLbl) pdfLbl.textContent='';
    const conf=document.getElementById('sub-confirm'); if(conf) conf.style.display='none';
  },
  close(){ const m=document.getElementById('submission-modal'); if(m){m.classList.remove('open');document.body.style.overflow='';} },
  onPdfSelect(input){
    const lbl=document.getElementById('sub-pdf-label');
    const file=input.files&&input.files[0];
    if(!file){ if(lbl) lbl.textContent=''; return; }
    const okType = file.type==='application/pdf' || file.type.startsWith('image/');
    if(!okType){ showToast('⚠ PDF or photo (JPG/PNG) only.',2800); input.value=''; if(lbl) lbl.textContent=''; return; }
    if(file.size>5*1024*1024){ showToast('⚠ Max file size is 5MB.',3500); input.value=''; if(lbl) lbl.textContent=''; return; }
    if(lbl) lbl.textContent=`📎 ${file.name} (${(file.size/1024/1024).toFixed(1)}MB)`;
  },
  async send(){
    const dept    = (document.getElementById('sub-dept')?.value||'').trim();
    const details = (document.getElementById('sub-details')?.value||'').trim();
    if(!dept){ showToast('⚠ Department is required.',2500); return; }
    if(!details){ showToast('⚠ Tell us what course/notes are missing.',2500); return; }

    const btn = document.getElementById('submission-send-btn');
    const originalText = btn ? btn.textContent : '';
    if (btn) { btn.textContent='Sending…'; btn.disabled=true; btn.style.opacity='0.6'; btn.style.cursor='not-allowed'; }
    const restoreBtn = () => { if (btn) { btn.textContent=originalText; btn.disabled=false; btn.style.opacity='1'; btn.style.cursor='pointer'; } };

    const entry = {
      id: 'sub_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),
      ts: Date.now(),
      code: (document.getElementById('sub-code')?.value||'').trim(),
      name: (document.getElementById('sub-name')?.value||'').trim(),
      dept, details,
      faculty: (document.getElementById('sub-faculty')?.value||'').trim(),
      status: 'pending',
    };

    /* Optional PDF/photo attachment — uploaded to Supabase Storage under
       submissions/{id}, with only the small HTTPS URL stored in the
       Supabase document. This is what makes a 5MB cap safe:
       base64-in-Supabase would have blown past the ~1MB-per-document
       limit almost immediately, which is exactly why the old version
       capped at 700KB. Supabase Storage has no such limit. */
    const pdfInput=document.getElementById('sub-pdf');
    const pdfFile=pdfInput&&pdfInput.files&&pdfInput.files[0];
    if(pdfFile){
      const url=await CloudSync.uploadFile(`submissions/${entry.id}`, pdfFile);
      if(url){ entry.fileURL=url; entry.fileName=pdfFile.name; entry.fileType=pdfFile.type; }
      else showToast('⚠ Attachment upload failed — submitting without it.',3500);
    }

    const submitted = await CloudSync.setDoc('submissions', entry.id, entry);
    if (!submitted) { showToast('⚠ Could not submit — please try again.', 4000); restoreBtn(); return; }
    /* This submission is visible in the admin dashboard's Submissions tab. */
    const conf=document.getElementById('sub-confirm'); if(conf) conf.style.display='block';
    showToast('✓ Submitted — thank you!');
    setTimeout(()=>this.close(), 1800);
  },
};

/* ═══════════════════════════════════════════════════════
   15. ADMIN PANEL
   — Direct login screen (s-admin-login)
   — Session persists in sessionStorage
   — Full course management via IDB (no localStorage quota)
   — Access code manager (add/edit/delete student codes)
═══════════════════════════════════════════════════════ */
const AdminPanel = {
  _BADGES:['🏆 Course Contributor','📚 Content Pioneer','⭐ Verified Helper','🔥 Active Scholar','🎖️ Top Student'],
  /* Extra courses added by admin (stored in localStorage — small data) */
  _KEY_EXTRA: 'oou_admin_extra_courses_v5',

  /* Extra courses added by admin — was reading/writing a raw, purely
     local localStorage key that nothing on the admin side ever wrote
     to (admin.js writes to CloudSync's 'admin_extra_courses' Supabase
     collection). That meant admin-added courses could never actually
     reach this student-facing course list, no matter what else was
     fixed. Routed through CloudSync now, matching admin.js exactly. */
  getExtraCourses(){ return Object.values(CloudSync.getAll('admin_extra_courses')); },
  setExtraCourses(arr){
    const prev = CloudSync.getAll('admin_extra_courses');
    const nextCodes = new Set(arr.map(x => x.code));
    Object.keys(prev).forEach(code => { if (!nextCodes.has(code)) CloudSync.deleteDoc('admin_extra_courses', code); });
    return Promise.all(arr.map(x => CloudSync.setDoc('admin_extra_courses', x.code, x)));
  },

  /* Merged course list: Config.courses + admin-added courses */
  getLiveCourses(){
    const extra=this.getExtraCourses();
    const base=[...Config.courses];
    extra.forEach(e=>{ if(!base.find(c=>c.code===e.code)) base.push(e); else { const i=base.findIndex(c=>c.code===e.code); if(i>=0) base[i]={...base[i],...e}; } });
    return base;
  },

  load(){
    const role=AdminAuth.getRole(); if(!role) return;
    const d=Store.getAdminData();
    const semSel=document.getElementById('admin-sem-select'); if(semSel) semSel.value=d.semester||'First Semester';
    const sesInp=document.getElementById('admin-session-inp'); if(sesInp) sesInp.value=d.session||'2025/2026';
    const examInp=document.getElementById('admin-exam-date'); if(examInp) examInp.value=d.examDate||'';
    const roleBadge=document.getElementById('admin-role-badge');
    if(roleBadge){ roleBadge.textContent=role==='full'?'🔑 Full Access':role==='editor'?'✏️ Editor':'👁 Viewer'; roleBadge.className='admin-role-badge '+role; }
    document.querySelectorAll('.admin-edit-only').forEach(el=>{ el.disabled=role==='viewer'; el.style.opacity=role==='viewer'?'0.4':'1'; });
    document.querySelectorAll('.admin-full-only').forEach(el=>{ el.disabled=role!=='full'; el.style.opacity=role!=='full'?'0.4':'1'; });
    this._renderBadgeManager();
    this._renderCourseList();
    this._renderUserManager();
    const countEl=document.getElementById('admin-course-count');
    if(countEl) countEl.textContent=this.getLiveCourses().length;
  },

  saveSettings(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const sem=document.getElementById('admin-sem-select')?.value||'First Semester';
    const sess=document.getElementById('admin-session-inp')?.value||'2025/2026';
    const exam=document.getElementById('admin-exam-date')?.value||'';
    const d=Store.getAdminData(); d.semester=sem; d.session=sess; d.examDate=exam;
    Store.setAdminData(d); ExamCountdown.render(); showToast('✓ Settings saved. Students see countdown instantly.');
  },

  /* ── Course Content Editor (IDB — no quota issues) ── */
  async openContentEditor(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const code=(document.getElementById('admin-content-code')?.value||'').trim().toUpperCase();
    if(!code){showToast('⚠ Enter a course code first.');return;}
    const existing=await IDB.get(code);
    const area=document.getElementById('admin-content-json');
    if(area) area.value=existing&&existing.metadata?JSON.stringify(existing,null,2):'';
    const panel=document.getElementById('admin-content-panel'); if(panel) panel.style.display='block';
    const lbl=document.getElementById('admin-content-code-label'); if(lbl) lbl.textContent=`Editing: ${code}`;
  },

  async saveAdminContent(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const code=(document.getElementById('admin-content-code')?.value||'').trim().toUpperCase();
    const json=(document.getElementById('admin-content-json')?.value||'').trim();
    if(!code||!json){showToast('⚠ Enter course code and paste JSON content.');return;}
    try {
      const parsed=JSON.parse(json);
      if(!parsed.metadata||!parsed.qbank) throw new Error('Missing metadata or qbank fields');
      const btn=document.getElementById('admin-save-content-btn'); if(btn){btn.disabled=true;btn.textContent='💾 Saving…';}
      const ok=await DataLoader.saveToIDB(code,parsed);
      if(btn){btn.disabled=false;btn.textContent='💾 Save — Goes Live Instantly';}
      if(ok){
        Dashboard.renderGrid();
        /* Auto-close editor after successful save */
        const panel=document.getElementById('admin-content-panel');
        if(panel) panel.style.display='none';
        const codeInp=document.getElementById('admin-content-code');
        if(codeInp) codeInp.value='';
        showToast(`✓ ${code} saved. Live for students instantly.`,4000);
      } else { showToast('⚠ Save failed — check browser support for IndexedDB.',5000); }
    } catch(e){ showToast(`⚠ Invalid JSON: ${e.message}`,5000); }
  },

  async clearAdminContent(){
    if(AdminAuth.getRole()!=='full'){showToast('⚠ Full access required.');return;}
    const code=(document.getElementById('admin-content-code')?.value||'').trim().toUpperCase();
    if(!code){showToast('⚠ Enter course code to clear.');return;}
    await IDB.del(code); DataLoader.invalidate(code);
    showToast(`✓ ${code} content cleared. Shows "coming soon" to students.`,3500);
  },

  /* ── Add new course to live catalogue ── */
  addCourse(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const code=(document.getElementById('new-course-code')?.value||'').trim().toUpperCase();
    const name=(document.getElementById('new-course-name')?.value||'').trim();
    const depts=(document.getElementById('new-course-depts')?.value||'').trim().toUpperCase().split(',').map(d=>d.trim()).filter(Boolean);
    if(!code||!name||!depts.length){showToast('⚠ Fill in code, name, and at least one department.');return;}
    if(this.getLiveCourses().find(c=>c.code===code)){showToast(`⚠ ${code} already exists. Edit via content editor instead.`);return;}
    const extra=this.getExtraCourses();
    extra.push({code,name,icon:'📚',color:'#3B6ED4',bg:'rgba(59,110,212,0.12)',dept:depts,weeks:12});
    /* Also add to deptCourses dynamically */
    depts.forEach(d=>{ if(Config.deptCourses[d]&&!Config.deptCourses[d].includes(code)) Config.deptCourses[d].push(code); });
    this.setExtraCourses(extra);
    ['new-course-code','new-course-name','new-course-depts'].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=''; });
    this._renderCourseList();
    Dashboard.renderGrid();
    const countEl=document.getElementById('admin-course-count'); if(countEl) countEl.textContent=this.getLiveCourses().length;
    showToast(`✓ ${code} added to catalogue. Students see it on next dashboard load.`,4000);
  },

  /* ── User (Access Code) Manager ── */
  _renderUserManager(){
    const el=document.getElementById('admin-user-list'); if(!el) return;
    const users=Store.getUsers();
    el.innerHTML=users.map((u,i)=>{
      const suspended=Store.isBlacklisted(u.code);
      const devCount=Store.getDevicesForCode(u.code).length;
      const maxDev=u.maxDevices||1;
      return `<div class="admin-user-row" style="${suspended?'opacity:0.5':''}">
        <span class="admin-u-code" style="color:${suspended?'var(--red)':'var(--gold-400)'}">${u.code}${suspended?' 🚫':''}</span>
        <span class="admin-u-name">${_safe(u.name)}</span>
        <span class="admin-u-dept">${_safe(u.dept)}|${_safe(u.level)}</span>
        <span class="admin-u-exp" style="color:${new Date(u.expiry)<new Date()?'var(--red)':'var(--text-300)'};font-size:10px">${u.expiry}</span>
        <span style="font-size:10px;color:var(--text-300)">${devCount}/${maxDev}📱</span>
        <button class="cgpa-del-btn" onclick="AdminPanel.toggleSuspend('${u.code}')" type="button" title="${suspended?'Unsuspend':'Suspend'}" style="background:${suspended?'rgba(0,214,143,0.1)':'rgba(255,165,2,0.1)'};color:${suspended?'var(--green)':'var(--orange)'}">${suspended?'✓':'⏸'}</button>
        <button class="cgpa-del-btn" onclick="AdminPanel.resetDevices('${u.code}')" type="button" title="Reset devices" style="background:rgba(59,110,212,0.1);color:#7BA3F5">📱</button>
        <button class="cgpa-del-btn admin-full-only" onclick="AdminPanel.deleteUser(${i})" type="button" ${AdminAuth.getRole()!=='full'?'disabled':''}>✕</button>
      </div>`;
    }).join('')||'<p style="color:var(--text-300);font-size:12px">No access codes yet.</p>';
  },

  addUser(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const code=(document.getElementById('new-user-code')?.value||'').trim();
    const name=(document.getElementById('new-user-name')?.value||'').trim();
    const dept=(document.getElementById('new-user-dept')?.value||'ECN').trim().toUpperCase();
    const level=(document.getElementById('new-user-level')?.value||'100L').trim().toUpperCase();
    const expiry=(document.getElementById('new-user-expiry')?.value||'');
    if(!code||!name||!expiry){showToast('⚠ Fill in code, name, and expiry date.');return;}
    const users=Store.getUsers();
    if(users.find(u=>u.code===code)){showToast(`⚠ Code "${code}" already exists.`);return;}
    const maxDevices=parseInt(document.getElementById('new-user-max-devices')?.value||'1')||1;
    users.push({code,name,dept,level,expiry,plan:'Premium',maxDevices});
    Store.setUsers(users);
    ['new-user-code','new-user-name','new-user-expiry'].forEach(id=>{ const e=document.getElementById(id); if(e) e.value=''; });
    this._renderUserManager();
    showToast(`✓ Access code "${code}" added for ${name}.`,3500);
  },

  toggleSuspend(code){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    if(Store.isBlacklisted(code)){ Store.unblacklist(code); showToast(`✓ ${code} reinstated. Student can log in immediately.`); }
    else { Store.blacklist(code); showToast(`✓ ${code} suspended. Student kicked out immediately.`,3500); }
    this._renderUserManager();
  },

  async resetDevices(code){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const ok = await Store.resetDevices(code);
    if(!ok){ showToast(`⚠ Could not confirm the reset for ${code} reached the cloud — check your connection and try again.`,5000); return; }
    showToast(`✓ Devices reset for ${code}. They can log in fresh on a new device.`,3500);
    this._renderUserManager();
  },

  deleteUser(i){
    if(AdminAuth.getRole()!=='full'){showToast('⚠ Full access required.');return;}
    const users=Store.getUsers(); const u=users[i];
    if(!u) return;
    users.splice(i,1); Store.setUsers(users); this._renderUserManager();
    showToast(`✓ Code "${u.code}" removed.`);
  },

  /* ── Badge Manager ── */
  _renderBadgeManager(){
    const el=document.getElementById('admin-badge-panel'); if(!el) return;
    const role=AdminAuth.getRole();
    el.innerHTML=`<div class="admin-section-title">🏅 Assign Student Badges</div>
      <div class="admin-form-row">
        <input id="badge-uid-inp" class="admin-inp" placeholder="Student Access Code" type="text">
        <select id="badge-sel" class="admin-sel">${this._BADGES.map(b=>`<option value="${b}">${b}</option>`).join('')}</select>
        <button class="admin-btn-gold admin-edit-only" type="button" onclick="AdminPanel.assignBadge()" ${role==='viewer'?'disabled':''}>Assign</button>
        <button class="admin-btn-red admin-edit-only" type="button" onclick="AdminPanel.removeBadgeFromStudent()" ${role==='viewer'?'disabled':''}>Remove</button>
      </div>
      <div id="badge-result" style="font-size:12px;color:var(--text-300);margin-top:6px"></div>`;
  },

  assignBadge(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const uid=(document.getElementById('badge-uid-inp')?.value||'').trim(); const badge=document.getElementById('badge-sel')?.value;
    if(!uid||!badge){showToast('⚠ Enter a student code and select a badge.');return;}
    Store.setBadge(uid,badge);
    const out=document.getElementById('badge-result'); if(out) out.textContent=`✓ Badge "${badge}" assigned to ${uid}`;
    showToast('✓ Badge assigned!');
  },

  removeBadgeFromStudent(){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const uid=(document.getElementById('badge-uid-inp')?.value||'').trim(); const badge=document.getElementById('badge-sel')?.value;
    if(!uid||!badge){showToast('⚠ Enter code and select badge to remove.');return;}
    Store.removeBadge(uid,badge);
    const out=document.getElementById('badge-result'); if(out) out.textContent=`✓ Badge "${badge}" removed from ${uid}`;
    showToast('✓ Badge removed.');
  },

  /* ── Course list ── */
  _renderCourseList(){
    const el=document.getElementById('admin-course-list'); if(!el) return;
    const courses=this.getLiveCourses().slice().sort((a,b)=>a.code.localeCompare(b.code));
    el.innerHTML=courses.map((c,i)=>{
      const deptStr=Array.isArray(c.dept)?c.dept.join(','):c.dept||'';
      return `<div class="admin-course-row" id="acr-${c.code}">
        <span class="admin-c-icon">${c.icon||'📚'}</span>
        <span class="admin-c-code" style="min-width:70px">${c.code}</span>
        <input class="admin-c-name-inp admin-inp admin-edit-only" value="${c.name||''}" placeholder="Course name"
          onchange="AdminPanel.updateCourseField('${c.code}','name',this.value)" style="flex:1;padding:5px 8px;font-size:12px">
        <input class="admin-c-dept-inp admin-inp admin-edit-only" value="${deptStr}" placeholder="Depts e.g. ECN,ACC"
          onchange="AdminPanel.updateCourseField('${c.code}','dept',this.value)" style="width:140px;padding:5px 8px;font-size:11px;text-transform:uppercase">
        <select class="admin-sel admin-edit-only" onchange="AdminPanel.updateCourseField('${c.code}','level',this.value)" style="padding:5px 6px;font-size:11px;width:80px">
          ${['100L','200L','300L','400L','500L'].map(l=>`<option ${_codeLevel(c.code)===l?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>`;
    }).join('');
  },

  updateCourseField(code,field,val){
    if(AdminAuth.getRole()==='viewer'){showToast('⚠ Viewer access only.');return;}
    const extra=this.getExtraCourses();
    const baseIdx=Config.courses.findIndex(c=>c.code===code);
    const extraIdx=extra.findIndex(c=>c.code===code);
    const processed=field==='dept'?val.toUpperCase().split(',').map(d=>d.trim()).filter(Boolean):val;
    if(extraIdx>=0){ extra[extraIdx][field]=processed; this.setExtraCourses(extra); }
    else if(baseIdx>=0){ Config.courses[baseIdx][field]=processed; }
    /* Also update deptCourses mapping if dept changed */
    if(field==='dept'&&Array.isArray(processed)){
      processed.forEach(d=>{ if(Config.deptCourses[d]&&!Config.deptCourses[d].includes(code)) Config.deptCourses[d].push(code); });
    }
    Dashboard.renderGrid();
    showToast(`✓ ${code} updated.`,2000);
  },

  async clearAllCache(){
    if(AdminAuth.getRole()!=='full'){showToast('⚠ Full access required.');return;}
    await IDB.clearAll();
    Object.keys(DataLoader._mem).forEach(k=>delete DataLoader._mem[k]);
    showToast('✓ All course content cleared from IndexedDB. Students get fresh content on next card tap.',4000);
  },
};



/* ═══════════════════════════════════════════════════════
   HAMBURGER SIDE MENU
═══════════════════════════════════════════════════════ */
const HamburgerMenu = {
  open() {
    const m  = document.getElementById('side-menu');
    const ov = document.getElementById('side-overlay');
    if (!m) return;
    m.classList.add('open');
    if (ov) ov.classList.add('visible');
    document.body.classList.add('side-menu-open');
    document.body.style.overflow = 'hidden';
    /* Populate user info every open so it's always fresh */
    const u = App.state.user;
    if (u) {
      const n = document.getElementById('side-user-name');
      const d = document.getElementById('side-user-dept');
      if (n) n.textContent = u.name || 'Student';
      if (d) d.textContent = (Config.deptName && Config.deptName[u.dept] ? Config.deptName[u.dept] : u.dept||'') + ' · ' + (App.state.level || u.level || '');
    }
  },
  close() {
    const m  = document.getElementById('side-menu');
    const ov = document.getElementById('side-overlay');
    if (!m) return;
    m.classList.remove('open');
    if (ov) { ov.classList.remove('visible'); ov.removeAttribute('style'); }
    document.body.classList.remove('side-menu-open');
    document.body.style.overflow = '';
  },
  isOpen() { const m = document.getElementById('side-menu'); return !!(m && m.classList.contains('open')); },
  toggle() { if (this.isOpen()) this.close(); else this.open(); },
};

/* ═══════════════════════════════════════════════════════
   THEME MANAGER
   dark = default navy | night = pure black | warm = cream
═══════════════════════════════════════════════════════ */
const ThemeManager = {
  apply(theme) {
    document.body.className = document.body.className
      .replace(/\btheme-\S+/g,'').trim();
    document.body.classList.add('theme-' + theme);
    Store.setTheme(theme);
    /* Update toggle UI */
    document.querySelectorAll('.theme-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.theme === theme));
  },
  init() { this.apply(Store.getTheme()); },
};

/* ═══════════════════════════════════════════════════════
   17. PROGRESS
═══════════════════════════════════════════════════════ */
const Progress = {
  render(){
    const u=App.state.user; const uid=u?(u.code||u.username||'anon'):'anon';
    const dept=(u&&u.dept)?u.dept.toUpperCase():'ECN'; const level=App.state.level||'100L';
    const liveCourses=AdminPanel.getLiveCourses();
    const allowedCodes=dept==='ALL'?liveCourses.map(c=>c.code):liveCourses.filter(c=>_courseForDept(c,dept)).map(c=>c.code);
    const seen=new Set();
    const courses=liveCourses.filter(c=>{if(!allowedCodes.includes(c.code))return false;if(_codeLevel(c.code)!==level)return false;if(seen.has(c.code))return false;seen.add(c.code);return true;});
    const all=Store.getScores(uid);
    const bars=document.getElementById('prog-bars'); const hist=document.getElementById('prog-hist');
    if(bars) bars.innerHTML=courses.map(c=>{const best=Store.getBestScore(uid,c.code);const pct=best||0;return `<div class="prog-row"><span class="prog-cname">${c.icon||'📚'} ${c.code}</span><div class="prog-bar-bg"><div class="prog-bar-fill" style="width:${pct}%"></div></div><span class="prog-pct">${best!==null?best+'%':'—'}</span></div>`;}).join('')||'<p style="color:var(--text-300);font-size:12px">No courses.</p>';
    if(hist) hist.innerHTML=!all.length?'<p style="font-size:12px;color:var(--text-300)">No quiz history yet.</p>':all.slice(0,15).map(s=>{const g=_grade(s.pct);return `<div class="hist-row"><span>${s.code}</span><span>${_fmtDate(s.date)}</span><span>${s.score}/${s.total} • ${s.pct}%</span><span class="grade-badge ${g}">${g}</span></div>`;}).join('');
  },
};

/* ═══════════════════════════════════════════════════════
   18. PROFILE
═══════════════════════════════════════════════════════ */
const Profile = {
  render(){
    const u=App.state.user; if(!u) return;
    const uid=u.code||u.username||'anon'; const name=u.name||uid||'Student';
    const init=name.split(' ').map(w=>w[0]||'').join('').slice(0,2).toUpperCase()||'S';
    const dept=(u.dept||'ECN').toUpperCase();
    const $=id=>document.getElementById(id); const setEl=(id,v)=>{ const e=$(id); if(e) e.textContent=v||'—'; };
    setEl('prof-av',init); setEl('prof-name',name);
    setEl('prof-sub',`${App.state.level} — ${_deptInfo(dept).faculty||'OOU'}`);
    const pi=$('prof-plan'); if(pi) pi.textContent=`★ ${u.plan||'Premium'}`;
    setEl('pf-id',uid); setEl('pf-lvl',App.state.allowedLevel);
    setEl('pf-dept',_deptInfo(dept).name||dept); setEl('pf-faculty',_deptInfo(dept).faculty||'—'); setEl('pf-plan',u.plan);
    try{setEl('pf-exp',new Date(u.expiry).toLocaleDateString('en-NG',{day:'numeric',month:'long',year:'numeric'}));}catch{setEl('pf-exp',u.expiry);}
    this._renderAiTier(uid);
    const all=Store.getScores(uid);
    setEl('pf-total',all.length); setEl('pf-best',all.length?Math.max(...all.map(s=>s.pct))+'%':'—');
    setEl('pf-courses',new Set(all.map(s=>s.code)).size);
    this._renderBadges(uid);
  },
  _renderAiTier(uid){
    const el=document.getElementById('prof-ai-tier'); if(!el) return;
    const tier=Store.aiTierLabel(uid);
    const days=Store.aiPlanDaysLeft(uid);
    if(tier==='exampass'){
      el.innerHTML=`<div class="prof-ai-tier-row plus">🔥 <strong>Exam Pass active</strong> — ${days} day${days!==1?'s':''} left <span class="prof-ai-limit">Unlimited AI uses/day</span></div><button class="btn-upgrade-plus" onclick="UpgradePlus.open()">👑 View Plans</button>`;
    } else if(tier==='plus'){
      el.innerHTML=`<div class="prof-ai-tier-row plus">💎 <strong>Plus active</strong> — ${days} day${days!==1?'s':''} left <span class="prof-ai-limit">10 AI uses/day</span></div><button class="btn-upgrade-plus" onclick="UpgradePlus.open()">🔥 Get Exam Pass (unlimited)</button>`;
    } else if (tier==='badge'){
      el.innerHTML=`<div class="prof-ai-tier-row badge">⭐ <strong>Badge Holder</strong> <span class="prof-ai-limit">3 AI uses/day</span></div><button class="btn-upgrade-plus" onclick="UpgradePlus.open()">👑 Upgrade to Plus / Exam Pass</button>`;
    } else {
      el.innerHTML=`<div class="prof-ai-tier-row free">🆓 <strong>Free tier</strong> <span class="prof-ai-limit">1 AI use/day</span></div><button class="btn-upgrade-plus" onclick="UpgradePlus.open()">👑 Upgrade to Plus / Exam Pass</button>`;
    }
  },
  _renderBadges(uid){
    const el=document.getElementById('prof-badges'); if(!el) return;
    const badges=Store.getBadges(uid);
    if(!badges.length){el.innerHTML='<p class="no-badges">No badges yet. Contribute content to earn one!</p>';return;}
    el.innerHTML=badges.map(b=>`<span class="badge-chip">${b}</span>`).join('');
  },
};

/* ═══════════════════════════════════════════════════════
   18.5 UPGRADE TO PLUS — AI Study Assistant paid tier
   Manual payment, exactly like the existing account-subscription
   pay-modal: bank transfer → WhatsApp with proof → admin manually
   flips the student to Plus from the Student Details panel (see
   admin.js AdminApp.upgradeToPlus). No gateway, no webhook, by
   deliberate choice — same reasoning as the rest of this app's
   payment flow.
═══════════════════════════════════════════════════════ */
const UpgradePlus = {
  open() {
    const m=document.getElementById('upgrade-modal'); if(!m) return;
    this._render();
    m.classList.add('open'); document.body.style.overflow='hidden';
  },
  close() {
    const m=document.getElementById('upgrade-modal'); if(!m) return;
    m.classList.remove('open'); document.body.style.overflow='';
  },
  _render() {
    const u=App.state.user; const uid=u?(u.code||u.username||'anon'):'anon';
    const tier=Store.aiTierLabel(uid);
    const setEl=(id,v)=>{ const e=document.getElementById(id); if(e) e.textContent=v||''; };
    setEl('upgrade-plus-price', Config.aiPlusPriceLabel);
    setEl('upgrade-exampass-price', Config.aiExamPass.priceLabel);
    setEl('upgrade-exampass-original-price', Config.aiExamPass.originalPriceLabel);
    setEl('upgrade-bank-name', Config.payment.bank);
    setEl('upgrade-acct-num', Config.payment.acct);
    setEl('upgrade-acct-holder', Config.payment.name);

    const plusMsg = encodeURIComponent(`Hello, I want to upgrade to OOU Study Pro Plus (AI Study Assistant). My Name: ${u?.name||'_______'}, Access Code: ${uid}. I have paid.`);
    const examMsg = encodeURIComponent(`Hello, I want to get the Exam Week Pass (AI Study Assistant — unlimited uses). My Name: ${u?.name||'_______'}, Access Code: ${uid}. I have paid.`);
    const plusBtn=document.getElementById('upgrade-wa-btn'); if(plusBtn) plusBtn.href=`https://wa.me/${Config.payment.wa}?text=${plusMsg}`;
    const examBtn=document.getElementById('upgrade-exampass-wa-btn'); if(examBtn) examBtn.href=`https://wa.me/${Config.payment.wa}?text=${examMsg}`;

    const status=document.getElementById('upgrade-current-status'); if(!status) return;
    const days=Store.aiPlanDaysLeft(uid);
    if (tier==='exampass') {
      status.innerHTML=`<div class="upgrade-status-active">🔥 Exam Pass active — ${days} day${days!==1?'s':''} left, unlimited uses.</div>`;
    } else if (tier==='plus') {
      status.innerHTML=`<div class="upgrade-status-active">💎 You're already on Plus — ${days} day${days!==1?'s':''} left.</div>`;
    } else {
      status.innerHTML='';
    }
  },
};

/* ═══════════════════════════════════════════════════════
   19. APP BOOT
═══════════════════════════════════════════════════════ */
const App = {
  state:{
    user:null,course:null,level:'100L',allowedLevel:'100L',
    quiz:{active:false,pool:[],current:0,score:0,answers:[],flagged:[],secondsLeft:Config.quizTime,_timerRef:null,code:null,mode:'cbt'},
  },

  init(){
    Router.onEnter('s-prog',()=>Progress.render());
    Router.onEnter('s-prof',()=>Profile.render());
    Router.onEnter('s-cgpa',()=>{});
    Router.onEnter('s-admin',()=>AdminPanel.load());

    const on=(id,ev,fn)=>document.getElementById(id)?.addEventListener(ev,fn);

    /* Student login */
    on('btn-login','click',()=>Auth.handleLogin());
    on('inp-user','keydown',e=>{if(e.key==='Enter')Auth.handleLogin();});
    on('inp-pass','keydown',e=>{if(e.key==='Enter')Auth.handleLogin();});
    on('pw-toggle','click',()=>Auth.togglePw());
    on('btn-get-access','click',()=>Auth._openPaywall(false));

    /* Admin login screen */

    /* Payment modal */
    on('pay-close','click',()=>Auth.closePaywall());
    on('btn-copy-acct','click',()=>Auth.copyAcct());
    on('btn-copy-upgrade-acct','click',()=>Auth.copyAcct('btn-copy-upgrade-acct'));
    on('btn-pay-continue','click',()=>Auth.continueToApp());
    document.getElementById('pay-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('pay-modal'))Auth.closePaywall();});
    document.getElementById('timeout-overlay')?.addEventListener('click',e=>{if(e.target===document.getElementById('timeout-overlay'))QuizEngine.closeTimeout();});

    /* Nav */
    on('hdr-progress','click',()=>Router.go('s-prog'));
    on('hdr-logout','click',()=>Auth.logout());
    on('crs-back-btn','click',()=>CourseScreen.goBack());
    on('crs-back-hdr','click',()=>CourseScreen.goBack());
    on('btn-logout-prof','click',()=>Auth.logout());
    document.querySelectorAll('.bn-btn[data-target],.hdr-btn[data-target]').forEach(btn=>{btn.addEventListener('click',()=>Router.go(btn.dataset.target));});

    /* Course tabs */
    on('tb-notes','click',()=>CourseScreen.showTab('notes'));
    on('tb-textbook','click',()=>CourseScreen.showTab('textbook'));
    on('tb-quiz','click',()=>CourseScreen.showTab('quiz'));

    /* Calculator */
    on('calc-fab','click',()=>Calculator.toggle());
    on('calc-close','click',()=>Calculator.close());
    document.querySelectorAll('.c-btn[data-v]').forEach(btn=>{btn.addEventListener('click',()=>Calculator.input(btn.dataset.v));});

    /* CGPA */
    on('btn-cgpa-nav','click',()=>CGPACalc.open());
    on('btn-cgpa-add','click',()=>CGPACalc.addRow());
    on('btn-cgpa-save','click',()=>CGPACalc.save());
    on('btn-cgpa-predict','click',()=>CGPACalc.openPredictor());
    on('btn-pred-solve','click',()=>CGPACalc.solvePredictor());
    on('cgpa-back','click',()=>Router.go('s-dash'));

    /* PDF Summarizer — legacy one-shot modal. Its DOM/handlers are left
       intact (harmless, still fully functional) but no longer reachable
       from the UI: the FAB now opens the rebuilt persistent AI Study
       Assistant chat instead (v2.4.1 — see StudyChat below). */
    on('pdf-close','click',()=>PDFSummarizer.close());
    on('past-attempt-close','click',()=>QuizEngine.closePastAttempt());
    document.getElementById('past-attempt-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('past-attempt-modal'))QuizEngine.closePastAttempt();});
    on('pdf-file-input','change',e=>PDFSummarizer.onFileSelect(e.target));
    document.getElementById('pdf-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('pdf-modal'))PDFSummarizer.close();});

    /* AI Study Assistant (persistent chat) */
    on('btn-pdf-summarizer','click',()=>StudyChat.open());
    on('aichat-close','click',()=>StudyChat.close());
    on('aichat-hamburger','click',()=>StudyChat.openSidebar());
    on('aichat-sidebar-close','click',()=>StudyChat.closeSidebar());
    on('aichat-sidebar-overlay','click',()=>StudyChat.closeSidebar());
    on('aichat-new-btn','click',()=>StudyChat.newSession());
    on('aichat-clear-history','click',()=>StudyChat.clearAllHistory());
    on('aichat-search','input',e=>StudyChat.filterSidebar(e.target));
    on('aichat-attach-btn','click',()=>StudyChat.onAttachClick());
    on('aichat-file-input','change',e=>StudyChat.onFileSelect(e.target));
    on('aichat-send-btn','click',()=>StudyChat.send());
    on('aichat-input','keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); StudyChat.send(); } });
    on('aichat-upgrade-crown','click',()=>UpgradePlus.open());

    /* Week Quiz */
    on('wq-submit','click',()=>WeekQuiz.submit());
    on('wq-close-btn','click',()=>WeekQuiz.close());
    document.getElementById('wq-modal')?.addEventListener('click',e=>{ if(e.target===document.getElementById('wq-modal')) WeekQuiz.close(); });

    /* Bug Report */
    on('btn-bug-report','click',()=>BugReport.open());
    on('bug-close','click',()=>BugReport.close());
    on('bug-send-btn','click',()=>BugReport.send());
    document.getElementById('bug-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('bug-modal'))BugReport.close();});
    on('btn-open-submission','click',()=>SubmissionForm.open());
    on('btn-open-submission-2','click',()=>SubmissionForm.open());
    on('submission-close','click',()=>SubmissionForm.close());
    on('submission-send-btn','click',()=>SubmissionForm.send());
    document.getElementById('sub-pdf')?.addEventListener('change',function(){ SubmissionForm.onPdfSelect(this); });
    document.getElementById('submission-modal')?.addEventListener('click',e=>{if(e.target===document.getElementById('submission-modal'))SubmissionForm.close();});

    /* Admin panel controls */
    on('admin-save-btn','click',()=>AdminPanel.saveSettings());
    on('btn-submit-quiz','click',()=>QuizEngine.confirmSubmit());
    on('admin-cache-clear','click',()=>AdminPanel.clearAllCache());
    on('admin-back-btn','click',()=>AdminAuth.logout());
    on('admin-add-course-btn','click',()=>AdminPanel.addCourse());
    on('admin-add-user-btn','click',()=>AdminPanel.addUser());
    on('admin-load-content-btn','click',()=>AdminPanel.openContentEditor());
    on('admin-save-content-btn','click',()=>AdminPanel.saveAdminContent());
    /* Live JSON validation */
    document.getElementById('admin-content-json')?.addEventListener('input',function(){
      const hint=document.getElementById('json-error-hint'); if(!hint) return;
      if(!this.value.trim()){hint.style.display='none';return;}
      try{JSON.parse(this.value);hint.style.display='none';}
      catch(e){hint.textContent='⚠ JSON Error: '+e.message;hint.style.display='block';}
    });
    on('admin-clear-content-btn','click',()=>AdminPanel.clearAdminContent());

    /* Level switcher */
    document.querySelectorAll('#dash-levels .lvl-btn').forEach(btn=>{
      btn.addEventListener('click',()=>{
        const sel=btn.dataset.level; const allowed=App.state.allowedLevel;
        if(allowed!=='ALL'&&sel!==allowed){
          showToast('🔒 Upgrade required for '+sel,3000);
          const lt=document.getElementById('lock-toast'); const lm=document.getElementById('lock-toast-msg');
          if(lm) lm.textContent=`${sel} is locked. Contact admin to upgrade.`;
          if(lt){lt.classList.add('show');setTimeout(()=>lt.classList.remove('show'),3500);}
          return;
        }
        document.querySelectorAll('#dash-levels .lvl-btn').forEach(b=>b.classList.remove('active'));
        btn.classList.add('active'); App.state.level=sel; Store.setLevel(sel); Dashboard.render();
      });
    });

    /* Theme buttons wired inside side-menu click delegation above */

    /* Hamburger menu */
    /* ── HAMBURGER: document-level delegation ──
       Works on ALL screens even inside display:none.
       Any element with data-open-menu or class .hbg
       triggers the menu regardless of screen state. */
    document.addEventListener('click', e => {
      const btn = e.target.closest('[data-open-menu], .hbg, #btn-settings-nav');
      if (btn) { HamburgerMenu.toggle(); return; }
      if (e.target.closest('#side-close-btn')) { HamburgerMenu.close(); return; }
      /* TAP ANYWHERE outside the menu closes it */
      if (HamburgerMenu.isOpen() && !e.target.closest('#side-menu')) { e.preventDefault(); e.stopPropagation(); HamburgerMenu.close(); return; }
    }, true); /* capture phase — fires before anything else */
    /* Side menu nav — delegation inside the nav element */
    document.getElementById('side-menu')?.addEventListener('click', e => {
      const item = e.target.closest('.side-nav-item[data-target]');
      if (item) { HamburgerMenu.close(); Router.go(item.dataset.target); return; }
      if (e.target.closest('#side-cgpa-btn'))   { HamburgerMenu.close(); CGPACalc.open();  return; }
      if (e.target.closest('#side-bug-btn'))    { HamburgerMenu.close(); BugReport.open(); return; }
      if (e.target.closest('#side-submission-btn')) { HamburgerMenu.close(); SubmissionForm.open(); return; }
      if (e.target.closest('#side-aichat-btn')) { HamburgerMenu.close(); StudyChat.open(); return; }
      if (e.target.closest('#side-logout-btn')) { HamburgerMenu.close(); Auth.logout();    return; }
      if (e.target.closest('#side-wa-btn'))     { window.open(Config.waGroup,'_blank','noopener,noreferrer'); return; }
      if (e.target.closest('.theme-btn')) {
        const btn = e.target.closest('.theme-btn');
        ThemeManager.apply(btn.dataset.theme);
      }
    });

    /* "Explain More" — one delegated listener covers every place a
       review item can appear (the live post-quiz review AND the
       past-attempt modal), instead of wiring it separately in each
       render function. */
    document.addEventListener('click', e => {
      const btn = e.target.closest('.explain-more-btn');
      if (btn) ExplainMore.run(btn, parseInt(btn.dataset.qi,10));
    });

    /* PWA install prompt — Android/Chrome gets the real browser-native
       prompt via beforeinstallprompt. iOS Safari has NO equivalent API
       at all — Apple simply doesn't expose one, for any website, this
       isn't something fixable from the web app's side. The only real
       option on iOS is a custom on-screen walkthrough for the manual
       Share → Add to Home Screen flow, which is what the modal below
       does (existed in HTML already, just never had JS behind it). */
    let _deferredPrompt = null;
    window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault(); _deferredPrompt = e;
      const banner = document.getElementById('pwa-install-banner');
      if (banner) banner.style.display = 'flex';
    });
    on('pwa-install-btn','click',async()=>{
      if (!_deferredPrompt) return;
      _deferredPrompt.prompt();
      const { outcome } = await _deferredPrompt.userChoice;
      _deferredPrompt = null;
      document.getElementById('pwa-install-banner')?.style && (document.getElementById('pwa-install-banner').style.display='none');
    });
    on('pwa-dismiss-btn','click',()=>{
      document.getElementById('pwa-install-banner')?.style && (document.getElementById('pwa-install-banner').style.display='none');
    });

    /* iOS install walkthrough */
    (() => {
      const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
      const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
      const dismissedKey = 'oou_ios_install_dismissed_v1';
      if (!isIOS || isStandalone || localStorage.getItem(dismissedKey)) return;
      setTimeout(() => {
        const modal = document.getElementById('ios-install-modal');
        if (modal) modal.style.display = 'flex';
      }, 2500); /* let the login screen settle first, don't ambush on load */
      on('ios-install-close','click',() => {
        const modal = document.getElementById('ios-install-modal');
        if (modal) modal.style.display = 'none';
        try { localStorage.setItem(dismissedKey, '1'); } catch {}
      });
    })();

    /* Escape closes modals */
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape') return;
      if(document.getElementById('pay-modal')?.classList.contains('open')) Auth.closePaywall();
      if(document.getElementById('timeout-overlay')?.classList.contains('open')) QuizEngine.closeTimeout();
      if(document.getElementById('calc-panel')?.classList.contains('open')) Calculator.close();
      if(document.getElementById('pdf-modal')?.classList.contains('open')) PDFSummarizer.close();
      if(document.getElementById('bug-modal')?.classList.contains('open')) BugReport.close();
      if(document.getElementById('submission-modal')?.classList.contains('open')) SubmissionForm.close();
    });

    /* Boot */
    (async()=>{
      ThemeManager.init(); /* apply saved theme before anything renders */
      AppLoader.show('Building your study space…');

      CloudSync.init();
      await CloudSync.signInStudent();

      /* Only 'students' actually blocks the login screen — it's the one
         thing needed to validate a code. Everything the dashboard needs
         (courses, departments, faculties, overrides, meta) loads in the
         background from here on, overlapping with however long it takes
         a human to type their name and code — by the time they hit
         Login, it's almost always already there. This is what makes the
         loading screen feel instant instead of waiting on 7 collections
         before showing anything. */
      await CloudSync.watch('students');
      /* the construction loader stays up until we know where to send the student (dashboard or login) */

      const restReady = Promise.all([
        CloudSync.watch('course_overrides'),
        CloudSync.watch('meta'),
        CloudSync.watch('admin_extra_courses'),
        CloudSync.watch('departments'),
        CloudSync.watch('faculties'),
      ]);
      App._dataReady = restReady; /* handleLogin() awaits this before opening the dashboard */

      /* Live sync: if the course a student currently has open gets
         edited by admin (any device), drop the in-memory cache for it
         so the next render picks up the fresh version instead of
         showing stale content until a manual reload. */
      let _qcrT = null;   /* v2.9.3: one admin save touches 3 tables — refresh once, not three times */
      const _quietCourseRefresh = () => { clearTimeout(_qcrT); _qcrT = setTimeout(() => { try { CourseScreen.refreshContent(); } catch (e) {} }, 600); };
      CloudSync.listen('course_content', _quietCourseRefresh);
      CloudSync.listen('course_textbook', _quietCourseRefresh);
      CloudSync.listen('course_qbank', _quietCourseRefresh);
      /* If admin suspends/reinstates or changes this student's own
         record while they're mid-session, reflect it without forcing
         a manual relogin. The dashboard is only redrawn when THIS
         student's own record actually changed — other students'
         activity must never disturb the screen. */
      const _selfSig = o => { const k=['name','dept','level','entry','track','option','expiry','plan','bothSems','maxDevices']; return JSON.stringify(k.map(f => (o && o[f]) === undefined ? null : o[f])); };
      CloudSync.watch('students', () => {
        const u = App.state.user; if (!u) return;
        if (Store.isBlacklisted(u.code)) {
          showToast('⚠ Your access has been suspended.', 5000);
          Auth.logout();
          return;
        }
        if (App.state._isAdminPreview) return;
        const rec = CloudSync.getDoc('students', u.code);
        if (!rec || _selfSig(rec) === _selfSig(u)) return;
        App.state.user = { ...u, ...rec, code: u.code, username: u.username || u.code };
        try { Store.setSession(App.state.user); } catch (e) {}
        if (Router.current === 's-dash') Dashboard.render();
      });

      /* v2.9.7: a code retired by the admin, or a device that lost its seat, found by the periodic self-check → sign out with a clear message.
         (Signing out by the student never retires a code and never frees a seat — only the admin can do those.) */
      CloudSync.onSelfStatus = (st) => {
        if (!App.state.user || App.state._isAdminPreview) return;
        if (st.retired) { showToast('This access code has been retired. Contact admin if this is a mistake.', 7000); Auth.logout(); }
        else if (st.deviceBlocked) { const m = st.deviceBlocked.max || 1; showToast(`This code is already active on ${m} device${m>1?'s':''}. Contact admin to add more device access.`, 7000); Auth.logout(); }
      };

      /* Legacy in-app admin panel retired — admin.html is the only real
         entry point now (its own two-factor login). Clear any stale
         session from before that change so it can never auto-open here. */
      Store.clearAdminSession();

      /* Then student session */
      await restReady; /* auto-login goes straight to the dashboard, so this DOES need everything ready */

      /* Website Access Control — if the admin switches the lock ON while a
         student is signed in, send them back to the login screen right away. */
      CloudSync.watch('meta', () => {
        const m = Auth._lockMsg();
        if (m && App.state.user && !App.state._isAdminPreview) { showToast('🔒 ' + m, 6000); Auth.logout(); }
        Auth._syncLockBanner();
      });

      /* "Student Portal" button inside the admin dashboard → admin preview */
      if (CloudSync.isAdminSession() && /[?&]preview=1/.test(location.search)) {
        try { history.replaceState(null, '', location.pathname); } catch {}
        Auth._enterPreview(); return;
      }
      if(Auth.tryAutoLogin()){ AppLoader.show('Downloading your study materials…'); await Preload.run(App.state.user, 5000); AppLoader.hide(); return; }

      /* Default: student login */
      Router.go('s-login');
      AppLoader.hide();
      Auth._syncLockBanner();
      setTimeout(()=>document.getElementById('inp-user')?.focus(),300);
    })();
  },
};

/* ═══════════════════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════════════════ */
function showToast(msg,duration=2600){ const t=document.getElementById('toast');if(!t)return;t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),duration); }
/* Offline notice — appears for a few seconds when the network drops, never stays on screen */
(function(){
  let wasOffline=false;
  function off(){ wasOffline=true; showToast('📡 Offline — your saved content still works',4500); }
  window.addEventListener('offline',off);
  window.addEventListener('online',()=>{ if(wasOffline){ wasOffline=false; showToast('✓ Back online',2200); } });
  window.addEventListener('load',()=>{ if(navigator.onLine===false) setTimeout(off,1200); });
})();
function _show(id){ const e=document.getElementById(id);if(e) e.style.display='block'; }
function _hide(id){ const e=document.getElementById(id);if(e) e.style.display='none'; }
function _safe(s){ if(typeof s!=='string') return String(s||''); return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
/* Same escaping admin.js's own _esc() already does (incl. quotes, safe
   to drop straight into an HTML attribute) — added here so app.js
   (student portal) has the same helper available; StudyChat uses this
   for session titles/snippets that get embedded in data-* attributes. */
function _esc(s){ if(typeof s!=='string') return String(s||''); return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

/* ── DIAGRAM/IMAGE MARKERS ──
   Course content (notes/textbook/quiz questions) can embed a marker
   like {{img:https://...}} or {{img:https://...|Figure 3: Cell wall}}
   anywhere in the text. This is the ONE function that turns that
   marker into a real <img>, used by every content surface — Notes,
   Textbook, Quiz questions, and Review — so "works the same
   everywhere" is true by construction, not by coincidence (four call
   sites, one implementation, can't drift apart).
   Content with no {{img:...}} marker at all renders exactly as before
   — this is purely additive. */
function renderWithImages(text) {
  if (!text) return '';
  return String(text).replace(/\{\{img:([^|}]+)(?:\|([^}]*))?\}\}/g, (m, url, caption) => {
    const cleanUrl = (url || '').trim();
    if (!cleanUrl) return '';
    const cap = caption ? `<div class="content-img-caption">${_safe(caption.trim())}</div>` : '';
    return `<div class="content-img-wrap"><img src="${cleanUrl}" alt="${caption ? _safe(caption.trim()) : 'Course diagram'}" loading="lazy" class="content-img">${cap}</div>`;
  });
}
function _shuffle(arr){ for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}return arr; }
function _grade(p){ return p>=70?'A':p>=60?'B':p>=50?'C':'F'; }
function _gradeColor(g){ return{A:'#00D68F',B:'#7BA3F5',C:'#FFA502',F:'#FF4757'}[g]||'#fff'; }
function _gradeMsg(g){ return{A:'🎉 Outstanding! Excellent mastery.',B:'👍 Very Good! Keep pushing.',C:'📖 Average. Review your notes and retry.',F:'💪 Needs Work. Study the notes carefully.'}[g]||''; }
function _daysLeft(iso){ try{const d=new Date(iso),n=new Date();n.setHours(0,0,0,0);return Math.ceil((d-n)/86400000);}catch{return 0;} }
function _fmtDate(iso){ try{return new Date(iso).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'2-digit'});}catch{return '—';} }
function _hexFade(hex,alpha){ try{const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);return `rgba(${r},${g},${b},${alpha})`;}catch{return `rgba(30,58,110,${alpha})`;} }

/* DOM ready */
document.addEventListener('DOMContentLoaded',()=>{
  App.init();
  if('serviceWorker' in navigator){ navigator.serviceWorker.register('./sw.js').then(r=>console.log('[SW] Registered, scope:',r.scope)).catch(e=>console.warn('[SW] Registration failed:',e)); }
});

/* ═══════════════════════════════════════════════════════
   NAV PILL — slides the highlight under the active tab of the
   floating bottom bar, and swipe-left closes the hamburger menu.
═══════════════════════════════════════════════════════ */
(function () {
  function sync() {
    document.querySelectorAll('.btm-nav').forEach(nav => {
      const act = nav.querySelector('.bn-btn.active') || nav.querySelector('.bn-btn');
      let ind = nav.querySelector('.bn-indicator');
      if (!ind) { ind = document.createElement('span'); ind.className = 'bn-indicator'; nav.appendChild(ind); }
      if (!act || !act.offsetWidth) { ind.style.opacity = 0; return; }
      ind.style.opacity = 1; ind.style.width = act.offsetWidth + 'px'; ind.style.transform = `translateX(${act.offsetLeft}px)`;
    });
  }
  let t; const soon = () => { clearTimeout(t); t = setTimeout(sync, 30); };
  /* v2.9.5: the highlight pill only needs to move when the ACTIVE tab inside the nav bar changes (a class change on a nav button),
     or when the nav bar appears / changes size (screen switch, rotation). So we watch just the nav bar(s) instead of every class
     change on the whole page (quiz options, timers, animations…), which used to trigger a layout measurement each time. */
  const _seen = new WeakSet(); let _mo = null, _ro = null;
  function attach() {
    if (!_mo) { _mo = new MutationObserver(soon); if ('ResizeObserver' in window) _ro = new ResizeObserver(soon); }
    document.querySelectorAll('.btm-nav').forEach(nav => {
      if (_seen.has(nav)) return; _seen.add(nav);
      _mo.observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'] });
      if (_ro) _ro.observe(nav);
    });
  }
  document.addEventListener('DOMContentLoaded', () => {
    attach(); sync();
    window.addEventListener('resize', soon); window.addEventListener('orientationchange', soon);
    let x0 = null;
    document.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    document.addEventListener('touchend', e => { if (x0 !== null && HamburgerMenu.isOpen() && x0 - e.changedTouches[0].clientX > 70) HamburgerMenu.close(); x0 = null; }, { passive: true });
  });
  window.addEventListener('load', () => { attach(); soon(); });
})();
