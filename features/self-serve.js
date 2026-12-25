/* ═══════════════════════════════════════════════════════════════════════════
   SelfServe — v2.13.0 · the "Get Access" purchase screen (Paystack).
   Faculties and departments are filled in automatically from the catalogue. The buyer picks
   faculty → department → level (and stream where the department has one) and a plan.
   Courses are NOT chosen here: they follow the department, as the admin assigns them.
   The browser sends only those choices; the server sets the price, the expiry and the department check.
   ═══════════════════════════════════════════════════════════════════════════ */
const SelfServe = {
  _style: `
    #ss-ov{position:fixed;inset:0;z-index:9800;background:rgba(3,8,18,.78);display:flex;align-items:flex-start;justify-content:center;padding:18px 12px;overflow:auto;font-family:'Inter',system-ui,sans-serif;color:#fff}
    #ss-card{width:100%;max-width:420px;background:linear-gradient(160deg,#0f2347,#071226);border:1px solid rgba(255,204,0,.22);border-radius:18px;padding:22px 20px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
    #ss-card h2{margin:0 0 4px;font:800 1.125rem 'Sora',sans-serif;color:#FFD866}
    #ss-card p{margin:0 0 14px;font-size:0.7812rem;line-height:1.5;color:rgba(255,255,255,.72)}
    #ss-card label{display:block;font-size:0.6562rem;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:rgba(255,255,255,.6);margin:12px 0 5px}
    #ss-card select,#ss-card input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff;font:600 0.875rem 'Inter',sans-serif}
    #ss-card select option{background:#0f2347;color:#fff}
    .ss-plans{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px}
    .ss-plan{border:1.5px solid rgba(255,255,255,.14);border-radius:12px;padding:11px 10px;text-align:center;cursor:pointer;background:rgba(255,255,255,.04)}
    .ss-plan.on{border-color:#FFCC00;background:rgba(255,204,0,.12)}
    .ss-plan b{display:block;font:800 0.875rem 'Sora',sans-serif;color:#fff}
    .ss-plan span{display:block;font-size:0.6875rem;color:rgba(255,255,255,.6);margin-top:3px}
    .ss-plan em{display:block;font:800 0.9375rem 'Sora',sans-serif;color:#FFD866;font-style:normal;margin-top:5px}
    #ss-go{width:100%;margin-top:16px;padding:14px;border:none;border-radius:12px;background:linear-gradient(135deg,#FFCC00,#FFD740);color:#1a1300;font:800 0.9375rem 'Sora',sans-serif;cursor:pointer}
    #ss-go:disabled{opacity:.5;cursor:default}
    #ss-msg{min-height:18px;margin-top:10px;font-size:0.7812rem;color:#ffb3b3;text-align:center}
    #ss-close{float:right;background:none;border:none;color:rgba(255,255,255,.7);font-size:1.375rem;cursor:pointer;line-height:1}
    .ss-code{font:800 1.625rem 'Sora',monospace;letter-spacing:1.5px;color:#FFD866;background:rgba(0,0,0,.35);border:1px dashed rgba(255,204,0,.5);border-radius:12px;padding:14px;text-align:center;margin:14px 0;user-select:all}
    .ss-code-row{display:flex;gap:8px;align-items:stretch;margin:14px 0}
    .ss-code-row .ss-code{flex:1;margin:0;font-size:1.375rem}
    .ss-copy{flex:none;padding:0 16px;border-radius:12px;border:1px solid rgba(255,204,0,.5);background:rgba(255,204,0,.12);color:#FFD866;font:800 0.8125rem 'Sora',sans-serif;cursor:pointer}
    .ss-copy:active{transform:scale(.96)}
    .ss-link{background:none;border:none;color:#FFD866;font:700 0.7812rem 'Inter',sans-serif;text-decoration:underline;cursor:pointer;padding:6px 0;display:block;margin:10px auto 0}
    .ss-hint{font-size:0.7188rem;color:rgba(255,255,255,.55);margin-top:8px}
    .ss-hint.ss-warn{color:#FFB020;font-weight:600}
    .ss-spin{width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,204,0,.2);border-top-color:#FFCC00;margin:18px auto;animation:ssSpin .9s linear infinite}
    @keyframes ssSpin{to{transform:rotate(360deg)}}`,

  _fnBase() { return `${(window.SupabaseConfig || {}).url}/functions/v1`; },
  _anon() { return (window.SupabaseConfig || {}).anonKey || ''; },
  _headers() { return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${this._anon()}`, 'apikey': this._anon() }; },
  _naira(kobo) { return '₦' + Math.round(Number(kobo || 0) / 100).toLocaleString('en-NG'); },
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _ensureStyle() { if (!document.getElementById('ss-style')) { const s = document.createElement('style'); s.id = 'ss-style'; s.textContent = this._style; document.head.appendChild(s); } },

  /* Departments and faculties: read fresh from the database (an anonymous session can read them), then fall back to
     what the app already holds, then to the course list itself. Faculty comes from the department record. */
  async _catalogue() {
    let rows = null;
    try {
      const sb = (typeof CloudSync !== 'undefined') ? CloudSync._sb : null;
      if (sb) {
        const res = await Promise.race([
          sb.from('departments').select('id,data'),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 6000)),
        ]);
        if (res && !res.error && Array.isArray(res.data) && res.data.length) {
          rows = res.data.map(r => ({ code: r.id, name: (r.data && r.data.name) || r.id, faculty: (r.data && r.data.faculty) || '' }));
        }
      }
    } catch (e) { rows = null; }
    if (!rows || !rows.length) {
      const depts = (typeof CloudSync !== 'undefined' && CloudSync.getAll) ? CloudSync.getAll('departments') : {};
      rows = Object.entries(depts || {}).map(([code, r]) => ({ code, name: (r && r.name) || code, faculty: (r && r.faculty) || '' }));
    }
    if (!rows.length) rows = this._fromCourses();
    rows = rows.map(r => ({ ...r, faculty: r.faculty || 'Other' }));
    rows.sort((a, b) => a.faculty.localeCompare(b.faculty) || a.name.localeCompare(b.name));
    return rows;
  },

  _fromCourses() {
    const all = (typeof Catalog !== 'undefined' && Catalog.getLiveCourses) ? Catalog.getLiveCourses() : [];
    const out = []; const seen = new Set();
    all.forEach(c => (Array.isArray(c.dept) ? c.dept : [c.dept]).forEach(d => {
      d = String(d || '').toUpperCase();
      if (d && d !== 'ALL' && !seen.has(d)) { seen.add(d); out.push({ code: d, name: d, faculty: '' }); }
    }));
    return out;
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
      <p>Choose your faculty, department, level and plan. You pay securely on Paystack, then your code appears on screen and is emailed to you.</p>
      <div id="ss-body"><div class="ss-spin"></div></div><div id="ss-msg"></div></div>`;
    document.body.appendChild(ov);
    document.body.style.overflow = 'hidden';
    ov.querySelector('#ss-close').onclick = () => this.close();
    const q = await this.quote();
    if (!q) { this._render(null, []); return; }
    if (!q.enabled) { this._render(q, []); return; }
    const list = await this._catalogue();
    this._list = list;
    this._render(q, list);
  },

  close() { document.getElementById('ss-ov')?.remove(); document.body.style.overflow = ''; },

  _render(q, list) {
    const body = document.getElementById('ss-body'); if (!body) return;
    if (!q) { body.innerHTML = '<p>We could not reach the payment service. Check your connection and try again.</p><button id="ss-go" type="button">Try again</button>'; body.querySelector('#ss-go').onclick = () => this.open(); return; }
    if (!q.enabled) { body.innerHTML = '<p>Online sales are closed right now. Please contact the admin.</p>'; return; }
    if (!list.length) { body.innerHTML = '<p>The department list is not available yet. Try again in a moment.</p><button id="ss-go" type="button">Try again</button>'; body.querySelector('#ss-go').onclick = () => this.open(); return; }
    const faculties = [...new Set(list.map(d => d.faculty))];
    const p = q.prices || {};
    body.innerHTML = `
      <label for="ss-name">Your full name</label>
      <input id="ss-name" type="text" autocomplete="name" maxlength="80" placeholder="e.g. Ada Okafor">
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
      <p class="ss-hint" id="ss-ready">Your courses are set automatically for your department and level.</p>
      <button id="ss-go" type="button">Continue to payment →</button>
      <button id="ss-lost" type="button" class="ss-link">Lost your access code?</button>`;

    let plan = 'semester';
    const ready = q.ready || {};
    const isReady = (d, l) => Array.isArray(ready[d]) && ready[d].includes(l);
    const refreshOption = () => {
      this._drawOption(q);
      /* v2.15.0: levels without uploaded courses cannot be bought */
      const d = dept.value;
      [...level.options].forEach(o => { if (!o.value) return; const ok = !d || isReady(d, o.value); o.disabled = !ok; o.textContent = o.value + (ok ? '' : ' · courses coming soon'); });
      if (level.value && d && !isReady(d, level.value)) level.value = '';
      const hint = document.getElementById('ss-ready'), go = document.getElementById('ss-go');
      const none = d && !['100L','200L','300L','400L','500L'].some(l => isReady(d, l));
      hint.textContent = none ? 'Courses for this department are not uploaded yet, so payment is closed for it. Please check back soon.' : 'Your courses are set automatically for your department and level.';
      hint.classList.toggle('ss-warn', !!none);
      go.disabled = !!none;
    };
    const fac = document.getElementById('ss-fac');
    const dept = document.getElementById('ss-dept');
    const level = document.getElementById('ss-level');
    fac.onchange = () => {
      dept.innerHTML = '<option value="">Choose a department</option>' + list.filter(d => d.faculty === fac.value)
        .map(d => `<option value="${this._esc(d.code)}">${this._esc(d.name)}${Array.isArray(ready[d.code]) && ready[d.code].length ? '' : ' · coming soon'}</option>`).join('');
      refreshOption();
    };
    dept.onchange = refreshOption;
    level.onchange = refreshOption;
    body.querySelectorAll('.ss-plan').forEach(el => el.onclick = () => {
      plan = el.dataset.plan;
      body.querySelectorAll('.ss-plan').forEach(x => x.classList.toggle('on', x === el));
    });
    document.getElementById('ss-lost').onclick = () => this._renderRecover();

    // one faculty: choose it for the visitor and fill the departments straight away
    if (faculties.length === 1) { fac.value = faculties[0]; fac.onchange(); }

    document.getElementById('ss-go').onclick = async () => {
      const buyerName = document.getElementById('ss-name').value.replace(/[<>"`]/g, '').trim().slice(0, 80);
      const email = document.getElementById('ss-email').value.trim().toLowerCase();
      const faculty = fac.value, deptVal = dept.value, levelVal = level.value;
      const msg = document.getElementById('ss-msg'); msg.textContent = '';
      if (buyerName.length < 2) { msg.textContent = 'Enter your full name.'; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Enter a valid email address.'; return; }
      if (!faculty || !deptVal) { msg.textContent = 'Choose your faculty and department.'; return; }
      if (!levelVal) { msg.textContent = 'Choose your level.'; return; }
      if (!isReady(deptVal, levelVal)) { msg.textContent = this._errText('no_courses'); return; }
      const optEl = document.getElementById('ss-opt');
      const option = optEl ? optEl.value : '';
      if (optEl && !option) { msg.textContent = 'Choose your stream.'; return; }
      const go = document.getElementById('ss-go'); go.disabled = true; go.textContent = 'Opening Paystack…';
      try {
        const r = await fetch(`${this._fnBase()}/self-serve-start`, { method: 'POST', headers: this._headers(), body: JSON.stringify({ email, faculty, dept: deptVal, level: levelVal, plan, option }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.authorization_url) { msg.textContent = this._errText(j.error); go.disabled = false; go.textContent = 'Continue to payment →'; return; }
        try { localStorage.setItem('ss_ref', j.reference); localStorage.setItem('ss_name', buyerName); } catch (e) {}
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
      sales_closed: 'Sales for this session have closed.', payment_unavailable: 'Payment could not start. Try again in a moment.',
      pick_option: 'Choose your stream.', no_courses: 'Courses for this department and level are not uploaded yet, so payment is closed for it. Please check back soon.', bad_option: 'That stream is not offered for this department.',
    })[code] || 'Something went wrong. Try again.';
  },

  /* Payment confirmed: show the code with a copy button, then sign the buyer in and open the dashboard. */
  _showIssued(j) {
    const body = document.getElementById('ss-body'); if (!body) return;
    let name = '';
    try { name = localStorage.getItem('ss_name') || ''; localStorage.removeItem('ss_ref'); } catch (e) {}
    const SECS = 6;
    body.innerHTML = `<p style="text-align:center">Payment confirmed. Your access code is:</p>
      <div class="ss-code-row"><div class="ss-code" id="ss-code">${this._esc(j.code)}</div>
        <button id="ss-copy" type="button" class="ss-copy" aria-label="Copy access code">Copy</button></div>
      <p style="text-align:center">${j.emailSent ? 'We have also emailed it to you.' : 'Copy this code and keep it safe. You need it to log in on a new device.'}</p>
      <p style="text-align:center" id="ss-count">Opening your dashboard in ${SECS} seconds…</p>
      <button id="ss-go" type="button">Go to dashboard now</button>`;
    document.getElementById('ss-copy').onclick = () => this._copy(j.code);
    document.getElementById('ss-go').onclick = () => this._enter(j.code, name);
    if (typeof showToast === 'function') showToast(`✓ Payment confirmed. Taking you to your dashboard in ${SECS} seconds…`, 4000);
    let left = SECS;
    clearInterval(this._countTimer);
    this._countTimer = setInterval(() => {
      left -= 1;
      const c = document.getElementById('ss-count');
      if (!c) { clearInterval(this._countTimer); return; }
      if (left > 0) c.textContent = `Opening your dashboard in ${left} second${left === 1 ? '' : 's'}…`;
      else { clearInterval(this._countTimer); this._enter(j.code, name); }
    }, 1000);
  },

  async _copy(code) {
    const btn = document.getElementById('ss-copy');
    let ok = false;
    try { await navigator.clipboard.writeText(code); ok = true; } catch (e) {
      try {   /* older browsers / non-secure contexts */
        const t = document.createElement('textarea'); t.value = code; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.appendChild(t); t.select(); ok = document.execCommand('copy'); t.remove();
      } catch (e2) { ok = false; }
    }
    if (btn) { btn.textContent = ok ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { if (document.getElementById('ss-copy')) btn.textContent = 'Copy'; }, 2000); }
    if (typeof showToast === 'function') showToast(ok ? '✓ Access code copied.' : 'Could not copy. Select the code and copy it by hand.', 2500);
  },

  /* Fills the login form with the new code and signs in, exactly as if the buyer had typed it. */
  _enter(code, name) {
    clearInterval(this._countTimer);
    if (this._entering) return; this._entering = true;
    try { localStorage.removeItem('ss_name'); } catch (e) {}
    history.replaceState(null, '', location.pathname);
    this.close();
    const u = document.getElementById('inp-user'), p = document.getElementById('inp-pass');
    if (u && !u.value.trim()) u.value = name || 'Student';
    if (p) p.value = code;
    if (typeof Auth !== 'undefined' && Auth.handleLogin) Auth.handleLogin();
  },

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
      if (j && j.status === 'issued' && j.code) { this._showIssued(j); return; }
      if (j && j.status === 'failed') { body().innerHTML = '<p style="text-align:center">This payment could not be confirmed. If money left your account, contact the admin with your email.</p>'; return; }
      if (j && j.status === 'unknown') { body().innerHTML = '<p style="text-align:center">We cannot find this payment. Start again from the home page.</p>'; return; }
      if (Date.now() - started > 180000) { body().innerHTML = '<p style="text-align:center">Still waiting for Paystack. Keep this page open or reopen it later with the same link.</p>'; return; }
      const p = body().querySelector('p');
      if (p) p.textContent = (j && j.status === 'processing') ? 'Creating your access code…' : 'Confirming your payment with Paystack…';
      setTimeout(tick, 3000);
    };
    tick();
  },
};

/* Wiring: the "Get Access" button opens this purchase screen instead of the old bank-transfer panel. */
(function wireSelfServe() {
  const start = () => {
    const btn = document.getElementById('btn-get-access');
    if (btn) btn.addEventListener('click', e => { e.preventDefault(); e.stopImmediatePropagation(); SelfServe.open(); }, true);
    const ref = (() => { try { return new URL(location.href).searchParams.get('ref'); } catch (e) { return null; } })();
    if (ref && /^OOU[a-z0-9]{16}$/.test(ref)) SelfServe.showStatus(ref);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
