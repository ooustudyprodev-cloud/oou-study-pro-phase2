/* ═══════════════════════════════════════════════════════════════════════════
   SelfServe — v2.11.0 · the "Get Access" purchase screen (Paystack).
   A visitor picks faculty → department → level and a plan, pays on Paystack's own page,
   and comes back here, where the new access code is shown and emailed.
   The browser sends only the choices; the server sets the price and the expiry date.
   ═══════════════════════════════════════════════════════════════════════════ */
const SelfServe = {
  _style: `
    #ss-ov{position:fixed;inset:0;z-index:9800;background:rgba(3,8,18,.78);display:flex;align-items:flex-start;justify-content:center;padding:18px 12px;overflow:auto;font-family:'Inter',system-ui,sans-serif;color:#fff}
    #ss-card{width:100%;max-width:420px;background:linear-gradient(160deg,#0f2347,#071226);border:1px solid rgba(255,204,0,.22);border-radius:18px;padding:22px 20px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
    #ss-card h2{margin:0 0 4px;font:800 18px 'Sora',sans-serif;color:#FFD866}
    #ss-card p{margin:0 0 14px;font-size:12.5px;line-height:1.5;color:rgba(255,255,255,.72)}
    #ss-card label{display:block;font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:rgba(255,255,255,.6);margin:12px 0 5px}
    #ss-card select,#ss-card input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff;font:600 14px 'Inter',sans-serif}
    #ss-card select option{background:#0f2347;color:#fff}
    .ss-plans{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px}
    .ss-plan{border:1.5px solid rgba(255,255,255,.14);border-radius:12px;padding:11px 10px;text-align:center;cursor:pointer;background:rgba(255,255,255,.04)}
    .ss-plan.on{border-color:#FFCC00;background:rgba(255,204,0,.12)}
    .ss-plan b{display:block;font:800 14px 'Sora',sans-serif;color:#fff}
    .ss-plan span{display:block;font-size:11px;color:rgba(255,255,255,.6);margin-top:3px}
    .ss-plan em{display:block;font:800 15px 'Sora',sans-serif;color:#FFD866;font-style:normal;margin-top:5px}
    #ss-go{width:100%;margin-top:16px;padding:14px;border:none;border-radius:12px;background:linear-gradient(135deg,#FFCC00,#FFD740);color:#1a1300;font:800 15px 'Sora',sans-serif;cursor:pointer}
    #ss-go:disabled{opacity:.5;cursor:default}
    #ss-msg{min-height:18px;margin-top:10px;font-size:12.5px;color:#ffb3b3;text-align:center}
    #ss-close{float:right;background:none;border:none;color:rgba(255,255,255,.7);font-size:22px;cursor:pointer;line-height:1}
    .ss-code{font:800 26px 'Sora',monospace;letter-spacing:1.5px;color:#FFD866;background:rgba(0,0,0,.35);border:1px dashed rgba(255,204,0,.5);border-radius:12px;padding:14px;text-align:center;margin:14px 0;user-select:all}
    #ss-courses{margin-top:10px;max-height:230px;overflow:auto;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:8px 10px;background:rgba(0,0,0,.2)}
    #ss-courses .ss-sem{font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:#FFD866;margin:8px 0 4px}
    #ss-courses label{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;color:rgba(255,255,255,.9);margin:0;padding:5px 0;text-transform:none;letter-spacing:0;font-weight:600}
    #ss-courses input{width:auto;margin-top:2px;accent-color:#FFCC00}
    .ss-tools{display:flex;gap:12px;font-size:11.5px;margin-top:6px}
    .ss-link{background:none;border:none;color:#FFD866;font:700 12.5px 'Inter',sans-serif;text-decoration:underline;cursor:pointer;padding:6px 0;display:block;margin:10px auto 0}
    .ss-spin{width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,204,0,.2);border-top-color:#FFCC00;margin:18px auto;animation:ssSpin .9s linear infinite}
    @keyframes ssSpin{to{transform:rotate(360deg)}}`,

  _cfg: null,
  _fnBase() { return `${(window.SupabaseConfig || {}).url}/functions/v1`; },
  _anon() { return (window.SupabaseConfig || {}).anonKey || ''; },
  _headers() { return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this._anon()}`, 'apikey': this._anon() }; },
  _naira(kobo) { return '₦' + Math.round(Number(kobo || 0) / 100).toLocaleString('en-NG'); },

  _ensureStyle() { if (!document.getElementById('ss-style')) { const s = document.createElement('style'); s.id = 'ss-style'; s.textContent = this._style; document.head.appendChild(s); } },

  /* faculty and department list comes from the catalogue the app already loads before login */
  _catalogue() {
    const depts = (typeof CloudSync !== 'undefined' && CloudSync.getAll) ? CloudSync.getAll('departments') : {};
    const list = Object.entries(depts || {}).map(([code, r]) => ({ code, name: (r && r.name) || code, faculty: (r && r.faculty) || 'Other' }));
    if (!list.length) {
      /* no department records yet: build the list from the courses themselves (faculty unknown → "Other") */
      const all = (typeof AdminPanel !== 'undefined' && AdminPanel.getLiveCourses) ? AdminPanel.getLiveCourses() : [];
      const seen = new Set();
      all.forEach(c => { (Array.isArray(c.dept) ? c.dept : [c.dept]).forEach(d => { d = String(d || '').toUpperCase(); if (d && d !== 'ALL' && !seen.has(d)) { seen.add(d); list.push({ code: d, name: d, faculty: 'Other' }); } }); });
    }
    list.sort((a, b) => a.faculty.localeCompare(b.faculty) || a.name.localeCompare(b.name));
    return list;
  },

  async quote() {
    try {
      const r = await fetch(`${this._fnBase()}/self-serve-status?quote=1`, { headers: this._headers() });
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { return null; }
  },

  async open() {
    this._ensureStyle();
    document.getElementById('ss-ov')?.remove();
    const ov = document.createElement('div'); ov.id = 'ss-ov';
    ov.innerHTML = `<div id="ss-card"><button id="ss-close" aria-label="Close">×</button>
      <h2>Get your access code</h2>
      <p>Choose your details and plan. You pay securely on Paystack, then your code appears on screen and is emailed to you.</p>
      <div id="ss-body"><div class="ss-spin"></div></div><div id="ss-msg"></div></div>`;
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    ov.querySelector('#ss-close').onclick = () => this.close();
    const q = await this.quote();
    this._cfg = q;
    this._render(q);
  },

  close() { document.getElementById('ss-ov')?.remove(); document.body.style.overflow = ''; },

  _render(q) {
    const body = document.getElementById('ss-body'); if (!body) return;
    if (!q) { body.innerHTML = '<p>We could not reach the payment service. Check your connection and try again.</p><button id="ss-go" type="button">Try again</button>'; body.querySelector('#ss-go').onclick = () => this.open(); return; }
    if (!q.enabled) { body.innerHTML = '<p>Online sales are closed right now. Please contact the admin.</p>'; return; }
    const list = this._catalogue();
    const faculties = [...new Set(list.map(d => d.faculty))];
    const p = q.prices || {};
    body.innerHTML = `
      <label for="ss-email">Email (your code is sent here)</label>
      <input id="ss-email" type="email" autocomplete="email" placeholder="you@example.com">
      <label for="ss-fac">Faculty</label>
      <select id="ss-fac"><option value="">Choose a faculty</option>${faculties.map(f => `<option>${this._esc(f)}</option>`).join('')}</select>
      <label for="ss-dept">Department</label>
      <select id="ss-dept"><option value="">Choose a department</option></select>
      <label for="ss-level">Level</label>
      <select id="ss-level"><option value="">Choose a level</option>${['100L','200L','300L','400L','500L'].map(l => `<option>${l}</option>`).join('')}</select>
      <div id="ss-opt-wrap"></div>
      <label>Plan</label>
      <div class="ss-plans">
        <div class="ss-plan on" data-plan="semester"><b>Semester</b><span>Current semester only</span><em>${this._naira(p.semester)}</em></div>
        <div class="ss-plan" data-plan="session"><b>Full session</b><span>Both semesters · to ${this._esc(q.sessionEnd || '')}</span><em>${this._naira(p.session)}</em></div>
      </div>
      <label>Courses you want</label>
      <div class="ss-tools"><button type="button" class="ss-link" id="ss-all" style="margin:0">Select all</button><button type="button" class="ss-link" id="ss-none" style="margin:0">Clear</button></div>
      <div id="ss-courses"><p style="margin:0">Choose your department and level to see the courses.</p></div>
      <button id="ss-go" type="button">Continue to payment →</button>
      <button id="ss-lost" type="button" class="ss-link">Lost your access code?</button>`;
    if (!list.length) document.getElementById('ss-msg').textContent = 'The department list is still loading. Wait a moment and reopen this screen.';
    let plan = 'semester';
    const redraw = () => { this._drawOption(q); this._drawCourses(q, () => plan); };
    body.querySelectorAll('.ss-plan').forEach(el => el.onclick = () => { plan = el.dataset.plan; body.querySelectorAll('.ss-plan').forEach(x => x.classList.toggle('on', x === el)); redraw(); });
    document.getElementById('ss-level').onchange = redraw;
    document.getElementById('ss-dept').addEventListener('change', redraw);
    document.getElementById('ss-all').onclick = () => document.querySelectorAll('#ss-courses input').forEach(i => i.checked = true);
    document.getElementById('ss-none').onclick = () => document.querySelectorAll('#ss-courses input').forEach(i => i.checked = false);
    document.getElementById('ss-lost').onclick = () => this._renderRecover();
    document.getElementById('ss-fac').onchange = e => {
      const f = e.target.value; const sel = document.getElementById('ss-dept');
      sel.innerHTML = '<option value="">Choose a department</option>' + list.filter(d => d.faculty === f).map(d => `<option value="${this._esc(d.code)}">${this._esc(d.name)}</option>`).join('');
    };
    document.getElementById('ss-go').onclick = async () => {
      const email = document.getElementById('ss-email').value.trim();
      const faculty = document.getElementById('ss-fac').value;
      const dept = document.getElementById('ss-dept').value;
      const level = document.getElementById('ss-level').value;
      const msg = document.getElementById('ss-msg'); msg.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Enter a valid email address.'; return; }
      if (!faculty || !dept) { msg.textContent = 'Choose your faculty and department.'; return; }
      if (!level) { msg.textContent = 'Choose your level.'; return; }
      const optEl = document.getElementById('ss-opt');
      const option = optEl ? optEl.value : '';
      if (optEl && !option) { msg.textContent = 'Choose your stream.'; return; }
      const shown = this._shownCodes || [];
      const picked = shown.filter(c => document.getElementById('ss-c-' + c)?.checked);
      const dropped = shown.filter(c => !picked.includes(c));
      if (!picked.length) { msg.textContent = 'Tick at least one course.'; return; }
      const go = document.getElementById('ss-go'); go.disabled = true; go.textContent = 'Opening Paystack…';
      try {
        const r = await fetch(`${this._fnBase()}/self-serve-start`, { method: 'POST', headers: this._headers(), body: JSON.stringify({ email, faculty, dept, level, plan, courses: picked, dropped, option }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.authorization_url) { msg.textContent = this._errText(j.error); go.disabled = false; go.textContent = 'Continue to payment →'; return; }
        try { localStorage.setItem('ss_ref', j.reference); } catch (e) {}
        window.location.href = j.authorization_url;
      } catch (e) { msg.textContent = 'Connection problem. Try again.'; go.disabled = false; go.textContent = 'Continue to payment →'; }
    };
  },

  /* departments that switch streams from 200 level show a stream picker (the admin sets the list in Settings) */
  _drawOption(q) {
    const wrap = document.getElementById('ss-opt-wrap'); if (!wrap) return;
    const dept = (document.getElementById('ss-dept') || {}).value;
    const level = (document.getElementById('ss-level') || {}).value;
    const list = (q.options && dept && Array.isArray(q.options[dept])) ? q.options[dept] : [];
    if (!list.length || !['200L','300L','400L','500L'].includes(level)) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = `<label for="ss-opt">Stream (your option)</label><select id="ss-opt"><option value="">Choose your stream</option>${list.map(o => `<option>${this._esc(o)}</option>`).join('')}</select>`;
  },

  _lvlOf(c) {
    if (typeof _codeLevel === 'function') { try { return _codeLevel(c.code); } catch (e) {} }
    const d = (String(c.code).match(/\d/) || ['0'])[0];
    return d + '00L';
  },

  /* the courses a visitor can keep: the department's courses at this level; current semester only for a semester plan */
  _drawCourses(q, getPlan) {
    const wrap = document.getElementById('ss-courses'); if (!wrap) return;
    const dept = (document.getElementById('ss-dept') || {}).value;
    const level = (document.getElementById('ss-level') || {}).value;
    this._shownCodes = [];
    if (!dept || !level) { wrap.innerHTML = '<p style="margin:0">Choose your department and level to see the courses.</p>'; return; }
    const all = (typeof AdminPanel !== 'undefined' && AdminPanel.getLiveCourses) ? AdminPanel.getLiveCourses() : [];
    const mine = all.filter(c => c && c.code && _courseForDept(c, dept) && this._lvlOf(c) === level);
    const plan = getPlan();
    const sems = plan === 'session' ? ['First', 'Second'] : [q.currentSemester || 'First'];
    const groups = sems.map(sem => ({ sem, items: mine.filter(c => (c.semester || 'First') === sem) })).filter(g => g.items.length);
    if (!groups.length) { wrap.innerHTML = '<p style="margin:0">No courses found for this department and level. Contact the admin.</p>'; return; }
    const shown = [];
    wrap.innerHTML = groups.map(g => `<div class="ss-sem">${this._esc(g.sem)} semester</div>` + g.items.map(c => {
      shown.push(c.code);
      const title = c.title || c.name || '';
      return `<label><input type="checkbox" id="ss-c-${this._esc(c.code)}" checked><span><b>${this._esc(c.code)}</b>${title ? ' — ' + this._esc(title) : ''}</span></label>`;
    }).join('')).join('');
    this._shownCodes = shown;
  },

  _renderRecover() {
    const body = document.getElementById('ss-body'); if (!body) return;
    body.innerHTML = `<p>Enter the email you paid with. If we find a purchase, we will send your access code to that email.</p>
      <label for="ss-rem">Email</label><input id="ss-rem" type="email" autocomplete="email" placeholder="you@example.com">
      <button id="ss-go" type="button">Send my code</button>
      <button id="ss-back" type="button" class="ss-link">Back</button>`;
    document.getElementById('ss-back').onclick = () => this.open();
    document.getElementById('ss-go').onclick = async () => {
      const email = document.getElementById('ss-rem').value.trim().toLowerCase();
      const msg = document.getElementById('ss-msg'); msg.textContent = '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Enter a valid email address.'; return; }
      try { await fetch(`${this._fnBase()}/self-serve-recover`, { method: 'POST', headers: this._headers(), body: JSON.stringify({ email }) }); } catch (e) {}
      body.innerHTML = '<p style="text-align:center">If we find purchases for this email, we have sent the code to it. Check your inbox and spam folder.</p>';
    };
  },

  _errText(code) {
    return ({
      bad_email: 'That email address does not look right.', bad_department: 'Choose a department from the list.',
      bad_level: 'Choose a level.', bad_plan: 'Choose a plan.', sales_off: 'Online sales are closed right now.',
      sales_closed: 'Sales for this session have closed.', pick_courses: 'Tick at least one course.', bad_courses: 'Your course list could not be read. Start again.', payment_unavailable: 'Payment could not start. Try again in a moment.',
    })[code] || 'Something went wrong. Try again.';
  },

  _esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },

  /* Shown when Paystack sends the buyer back with ?ref=… : polls until the code is issued. */
  async showStatus(ref) {
    this._ensureStyle();
    const ov = document.createElement('div'); ov.id = 'ss-ov';
    ov.innerHTML = `<div id="ss-card"><h2>Your payment</h2><div id="ss-body"><div class="ss-spin"></div><p style="text-align:center">Confirming your payment with Paystack…</p></div><div id="ss-msg"></div></div>`;
    document.body.appendChild(ov);
    const body = () => document.getElementById('ss-body');
    const started = Date.now();
    const tick = async () => {
      if (!document.getElementById('ss-ov')) return;
      let j = null;
      try { const r = await fetch(`${this._fnBase()}/self-serve-status?ref=${encodeURIComponent(ref)}`, { headers: this._headers() }); j = await r.json(); } catch (e) {}
      if (j && j.status === 'issued' && j.code) {
        try { localStorage.removeItem('ss_ref'); } catch (e) {}
        body().innerHTML = `<p style="text-align:center">Payment confirmed. Your access code is:</p>
          <div class="ss-code">${this._esc(j.code)}</div>
          <p style="text-align:center">${j.emailSent ? 'We have also emailed it to you.' : 'We could not send the email just now. Keep this code safe — it is shown here only once you can reopen it from this link.'}</p>
          <p style="text-align:center">Log in on the home page with this code. Your access runs until the date shown on the dashboard.</p>
          <button id="ss-go" type="button" onclick="document.getElementById('ss-ov').remove();history.replaceState(null,'',location.pathname)">Go to login</button>`;
        return;
      }
      if (j && j.status === 'failed') { body().innerHTML = '<p style="text-align:center">This payment could not be confirmed. If money left your account, contact the admin with your email.</p>'; return; }
      if (j && j.status === 'unknown') { body().innerHTML = '<p style="text-align:center">We cannot find this payment. Start again from the home page.</p>'; return; }
      if (Date.now() - started > 180000) { body().innerHTML = `<p style="text-align:center">Still waiting for Paystack. Keep this page open or reopen it later with the same link.</p>`; return; }
      body().querySelector('p') && (body().querySelector('p').textContent = (j && j.status === 'processing') ? 'Creating your access code…' : 'Confirming your payment with Paystack…');
      setTimeout(tick, 3000);
    };
    tick();
  },
};

/* Wiring: the "Get Access" button opens the new purchase screen instead of the old bank-transfer panel. */
(function wireSelfServe() {
  const start = () => {
    const btn = document.getElementById('btn-get-access');
    if (btn) btn.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); SelfServe.open(); }, true);
    const ref = (() => { try { return new URL(location.href).searchParams.get('ref'); } catch (e) { return null; } })();
    if (ref && /^OOU[a-z0-9]{16}$/.test(ref)) SelfServe.showStatus(ref);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
