/* ═══════════════════════════════════════════════════════════════════════════
   SelfServeAdmin — v2.11.2 · Settings card: the purchase switch, prices, school dates, current semester,
   streams (options) per department, and the list of purchases. Saving needs a FULL admin; the server checks every value.
   Nothing here is needed to use the admin dashboard: the purchase switch cannot lock an admin out.
   ═══════════════════════════════════════════════════════════════════════════ */
const SelfServeAdmin = {
  _style: `
    .ss-adm-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px}
    .ss-adm-grid .full{grid-column:1 / -1}
    .ss-adm-tbl{width:100%;border-collapse:collapse;font-size:0.75rem}
    .ss-adm-tbl th,.ss-adm-tbl td{padding:7px 6px;border-bottom:1px solid var(--a-border);text-align:left;vertical-align:top}
    .ss-adm-tbl th{font-size:0.6562rem;text-transform:uppercase;letter-spacing:.4px;color:var(--a-text-3)}
    .ss-adm-off{color:var(--a-red);font-weight:700}
    .ss-adm-on{color:var(--a-green);font-weight:700}
    @media (max-width:640px){.ss-adm-grid{grid-template-columns:1fr}}`,

  _ensureStyle() { if (!document.getElementById('ss-adm-style')) { const s = document.createElement('style'); s.id = 'ss-adm-style'; s.textContent = this._style; document.head.appendChild(s); } },
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _naira(kobo) { return Math.round(Number(kobo || 0) / 100); },

  async render() {
    this._ensureStyle();
    const host = document.getElementById('ss-admin-host'); if (!host) return;
    host.innerHTML = '<div class="a-card"><div class="a-card-title">🛒 Self-serve purchases</div><div style="font-size:0.75rem;color:var(--a-text-3)">Loading…</div></div>';
    const r = await CloudSync._adminRpc('admin_get_self_serve');
    if (!r.ok || !r.data) { host.innerHTML = '<div class="a-card"><div class="a-card-title">🛒 Self-serve purchases</div><div style="font-size:0.75rem;color:var(--a-red)">Could not load the purchase settings. Check your connection and reload.</div></div>'; return; }
    const c = r.data || {};
    const full = (typeof AdminApp !== 'undefined' && AdminApp._role === 'full');
    const dis = full ? '' : 'disabled';
    const pr = c.prices || {};
    const opts = c.options && Object.keys(c.options).length ? JSON.stringify(c.options, null, 2) : '{\n  "SLT": ["Biology", "Chemistry"]\n}';
    host.innerHTML = `
      <div class="a-card" style="margin-bottom:14px">
        <div class="a-card-title">🛒 Self-serve purchases ${c.enabled ? '<span class="ss-adm-on">● ON</span>' : '<span class="ss-adm-off">● OFF</span>'}</div>
        <div style="font-size:0.75rem;color:var(--a-text-3);margin-bottom:12px">
          When ON, visitors can buy access on the home page. When OFF, the purchase screen says sales are closed. The admin dashboard is not affected either way.
          ${full ? '' : '<br><b>You can view these settings. Only a full admin can change them.</b>'}</div>
        <div class="ss-adm-grid">
          <label class="full" style="display:flex;gap:10px;align-items:center;font-weight:700"><input type="checkbox" id="ssa-enabled" ${c.enabled ? 'checked' : ''} ${dis} style="width:auto"> Sales are ON</label>
          <div><label class="a-form-label">Semester price (₦)</label><input id="ssa-semester" class="a-inp" type="number" min="1" value="${this._naira(pr.semester)}" ${dis}></div>
          <div><label class="a-form-label">Full session price (₦)</label><input id="ssa-session" class="a-inp" type="number" min="1" value="${this._naira(pr.session)}" ${dis}></div>
          <div><label class="a-form-label">First semester ends</label><input id="ssa-sem1" class="a-inp" type="date" value="${this._esc(c.sem1End || '')}" ${dis}></div>
          <div><label class="a-form-label">Session ends</label><input id="ssa-sessionEnd" class="a-inp" type="date" value="${this._esc(c.sessionEnd || '')}" ${dis}></div>
          <div class="full" style="font-size:0.6875rem;color:var(--a-text-3);margin-top:-4px">Only the day and month of these dates matter: every year they move forward by themselves. The session label moves on 1 October; sales close after “Session ends” and reopen on 1 October.</div>
          <div><label class="a-form-label">Current semester (for semester plans)</label>
            <select id="ssa-cur" class="a-sel" ${dis}><option ${c.currentSemester !== 'Second' ? 'selected' : ''}>First</option><option ${c.currentSemester === 'Second' ? 'selected' : ''}>Second</option></select></div>
          <div><label class="a-form-label">Session (automatic)</label><input id="ssa-session-label" class="a-inp" value="${this._esc(AcademicYear.current(c.sessionEnd))}" readonly title="Moves to the next session on 1 October"></div>
          <div><label class="a-form-label">Devices per new code</label><input id="ssa-devices" class="a-inp" type="number" min="1" max="5" value="${Number(c.maxDevices) || 1}" ${dis}></div>
          <div class="full"><label class="a-form-label">Streams (options) by department, JSON</label>
            <textarea id="ssa-options" class="a-inp" rows="5" style="font-family:monospace;font-size:0.75rem" ${dis}>${this._esc(opts)}</textarea>
            <div style="font-size:0.6875rem;color:var(--a-text-3);margin-top:4px">Each department lists its streams. From 200 level, a buyer must pick one. Use the exact names the course lists use after the department.</div></div>
        </div>
        ${full ? '<div style="margin-top:12px"><button class="a-btn a-btn-gold" id="ssa-save">💾 Save purchase settings</button></div>' : ''}
      </div>
      <div class="a-card">
        <div class="a-card-title">Purchases <button class="a-btn a-btn-outline a-btn-sm" id="ssa-refresh" style="margin-left:8px">↻ Refresh</button></div>
        <div id="ssa-orders" style="overflow:auto;font-size:0.75rem;color:var(--a-text-3)">Loading…</div>
      </div>`;
    if (full) document.getElementById('ssa-save').onclick = () => this.save();
    document.getElementById('ssa-refresh').onclick = () => this.loadOrders();
    this.loadOrders();
  },

  _payload() {
    const val = id => document.getElementById(id)?.value;
    let options;
    try { options = JSON.parse(val('ssa-options') || '{}'); } catch (e) { throw new Error('The streams box is not valid JSON.'); }
    const kobo = v => Math.round(Number(v) * 100);
    return {
      enabled: !!document.getElementById('ssa-enabled')?.checked,
      prices: { semester: kobo(val('ssa-semester')), session: kobo(val('ssa-session')) },
      sem1End: val('ssa-sem1'), sessionEnd: val('ssa-sessionEnd'),
      currentSemester: val('ssa-cur'), session: AcademicYear.current(val('ssa-sessionEnd')),
      maxDevices: Number(val('ssa-devices')) || 1, options,
    };
  },

  async save() {
    let p;
    try { p = this._payload(); } catch (e) { toast('⚠ ' + e.message, 5000); return; }
    const btn = document.getElementById('ssa-save'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    const r = await CloudSync._adminRpc('admin_set_self_serve', { p });
    if (btn) { btn.disabled = false; btn.textContent = '💾 Save purchase settings'; }
    if (!r.ok) { toast('⚠ ' + (r.error?.message || 'Not saved.').replace(/^.*?: /, ''), 6500); return; }
    try {   /* students and the admin compute the session label from this day (see academic-year.js) */
      const s = LS.getSettings(), md = AcademicYear.endMD(p.sessionEnd);
      if (s.sessionEndMD !== md) { s.sessionEndMD = md; s.session = AcademicYear.current(md); LS.setSettings(s); }
    } catch (e) {}
    toast(p.enabled ? '✓ Saved. Sales are ON.' : '✓ Saved. Sales are OFF.', 3500);
    this.render();
  },

  async loadOrders() {
    const el = document.getElementById('ssa-orders'); if (!el) return;
    const r = await CloudSync._adminRpc('admin_orders_list', { p_limit: 60 });
    if (!r.ok) { el.textContent = 'Could not load purchases.'; return; }
    const rows = Array.isArray(r.data) ? r.data : [];
    if (!rows.length) { el.textContent = 'No purchases yet.'; return; }
    const st = s => ({ issued: '✅ issued', paid: '💳 paid', issuing: '⏳ issuing', pending: '… pending', failed: '⚠ failed' })[s] || s;
    el.innerHTML = `<table class="ss-adm-tbl"><thead><tr><th>When</th><th>Email</th><th>Dept · level</th><th>Plan</th><th>Status</th><th>Code</th><th>Email sent</th></tr></thead><tbody>
      ${rows.map(o => `<tr>
        <td>${this._esc(String(o.created_at || '').slice(0, 16).replace('T', ' '))}</td>
        <td>${this._esc(o.email)}</td>
        <td>${this._esc(o.dept)} · ${this._esc(o.level)}${o.option ? '<br><span style="color:var(--a-text-3)">' + this._esc(o.option) + '</span>' : ''}</td>
        <td>${o.plan === 'session' ? 'Full session' : 'Semester'} · ₦${this._naira(o.amount_kobo).toLocaleString('en-NG')}</td>
        <td>${st(o.status)}</td>
        <td style="font-family:monospace;font-weight:700">${this._esc(o.code || '—')}</td>
        <td>${o.code ? (o.email_sent ? 'yes' : '<span class="ss-adm-off">no</span>') : '—'}</td></tr>`).join('')}
      </tbody></table>`;
  },
};
