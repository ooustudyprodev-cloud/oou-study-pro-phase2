/* ════════════════════════════════════════════════════════════════════════
   CommandCenter — v2.14.0 · the A1 Command Center Overview row.
   Sales (today, 7 days, 14-day chart from paid self-serve orders), device requests
   waiting, and group chat activity. Sits under the existing stat cards; the existing
   activity feed and exam countdown stay where they are.
   ════════════════════════════════════════════════════════════════════════ */
const CommandCenter = {
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _naira(k) { return '₦' + Math.round((Number(k) || 0) / 100).toLocaleString('en-NG'); },

  mount() {
    document.body.classList.add('a-dark', 'a-cmd');
    const tab = document.getElementById('tab-overview'); if (!tab || document.getElementById('cc-row')) return;
    const title = tab.querySelector('.a-page-title');
    if (title) title.innerHTML = 'Overview<span class="cc-live"><i></i>LIVE</span>';
    const row = document.createElement('div');
    row.id = 'cc-row'; row.className = 'cc-grid';
    row.innerHTML = `
      <div class="a-card">
        <div class="cc-head"><div class="a-card-title">Sales · last 14 days</div><small>self-serve · Paystack</small></div>
        <div class="cc-kpis"><div><small>Today</small><b class="g" id="cc-today">—</b></div><div><small>Last 7 days</small><b id="cc-week">—</b></div><div><small>Codes today</small><b id="cc-codes">—</b></div></div>
        <div class="cc-chart" id="cc-chart"><div style="font-size:0.75rem;color:var(--a-text-3);padding:40px 0;text-align:center">Loading…</div></div>
      </div>
      <div class="cc-side">
        <div class="a-card">
          <div class="cc-head"><div class="a-card-title">Device requests</div><button class="cc-link" type="button" onclick="AdminApp.goTab('devices')">Open</button></div>
          <div id="cc-devices"><div class="cc-sub">Loading…</div></div>
        </div>
        <div class="a-card">
          <div class="cc-head"><div class="a-card-title">Payment readiness</div><button class="cc-link" type="button" onclick="AdminApp.goTab('readiness')">Open</button></div>
          <div id="cc-ready"><div class="cc-sub">Loading…</div></div>
        </div>
        <div class="a-card">
          <div class="cc-head"><div class="a-card-title">Group chats</div><button class="cc-link" type="button" onclick="AdminApp.goTab('chats')">Open</button></div>
          <div id="cc-chats"><div class="cc-sub">Loading…</div></div>
        </div>
      </div>`;
    const grid = document.getElementById('stat-grid');
    grid.parentNode.insertBefore(row, grid.nextSibling);
  },

  async render() {
    if (!document.getElementById('cc-row')) this.mount();
    await Promise.all([this.sales(), this.devices(), this.chats(), this.ready()]);
  },

  async sales() {
    const r = await CloudSync._adminRpc('admin_sales_daily', { p_days: 14 });
    const el = document.getElementById('cc-chart'); if (!el) return;
    if (!r.ok || !Array.isArray(r.data)) { el.innerHTML = '<div style="font-size:0.75rem;color:var(--a-text-3);padding:40px 0;text-align:center">Sales need a full admin sign-in.</div>'; return; }
    const d = r.data, today = d[d.length - 1] || { kobo: 0, count: 0 };
    document.getElementById('cc-today').textContent = this._naira(today.kobo);
    document.getElementById('cc-week').textContent = this._naira(d.slice(-7).reduce((a, x) => a + Number(x.kobo || 0), 0));
    document.getElementById('cc-codes').textContent = today.count;
    const W = 600, H = 170, max = Math.max(1, ...d.map(x => Number(x.kobo) || 0));
    const px = i => 6 + i * (W - 12) / Math.max(1, d.length - 1), py = v => H - 10 - (Number(v) || 0) * (H - 28) / max;
    let line = `M${px(0)},${py(d[0].kobo)}`;
    for (let i = 1; i < d.length; i++) { const x0 = px(i - 1), x1 = px(i), y0 = py(d[i - 1].kobo), y1 = py(d[i].kobo), cx = (x0 + x1) / 2; line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
    const area = `${line} L${px(d.length - 1)},${H} L${px(0)},${H} Z`;
    const grid = [0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${H - 10 - f * (H - 28)}" y2="${H - 10 - f * (H - 28)}" stroke="rgba(140,190,255,.12)" stroke-dasharray="3 5"/>`).join('');
    const fmt = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Sales for the last 14 days">
      <defs><linearGradient id="ccg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFCC00" stop-opacity=".32"/><stop offset="1" stop-color="#FFCC00" stop-opacity="0"/></linearGradient></defs>
      ${grid}<path d="${area}" fill="url(#ccg)"/><path d="${line}" fill="none" stroke="#FFCC00" stroke-width="2.5" vector-effect="non-scaling-stroke"/>
      <circle cx="${px(d.length - 1)}" cy="${py(today.kobo)}" r="4.5" fill="#FFCC00"/></svg>
      <div class="cc-xl">${[0, 3, 7, 10, d.length - 1].filter(i => d[i]).map(i => `<span>${fmt(d[i].day)}</span>`).join('')}</div>
      <div class="cc-sub" style="margin-top:6px">Highest day: ${this._naira(max === 1 ? 0 : max)}</div>`;
  },

  async devices() {
    const el = document.getElementById('cc-devices'); if (!el) return;
    if (typeof DeviceRequestsAdmin === 'undefined' || !(await DeviceRequestsAdmin.refresh())) { el.innerHTML = '<div class="cc-sub">Could not load.</div>'; return; }
    const p = DeviceRequestsAdmin._rows.filter(x => x.status === 'pending');
    el.innerHTML = `<div class="cc-big">${p.length}</div><div class="cc-sub">${p.length === 1 ? 'request waiting' : 'requests waiting'}</div>` +
      p.slice(0, 3).map(x => `<div class="cc-dr"><span>${this._esc(x.name || x.code)}<small>${this._esc(x.code)} · ${this._esc(x.label || 'new device')}</small></span></div>`).join('');
  },

  async ready() {
    const el = document.getElementById('cc-ready'); if (!el) return;
    if (typeof ReadinessAdmin === 'undefined' || !(await ReadinessAdmin.refresh())) { el.innerHTML = '<div class="cc-sub">Could not load.</div>'; return; }
    const s = ReadinessAdmin.summary();
    el.innerHTML = `<div class="cc-big">${s.open}</div><div class="cc-sub">class levels open for payment</div>` +
      (s.emptyPaid ? `<div class="cc-sub" style="margin-top:8px"><b style="color:var(--a-red)">${s.emptyPaid} level${s.emptyPaid > 1 ? 's have' : ' has'} students but no course content</b></div>` : '<div class="cc-sub" style="margin-top:8px">Levels without uploaded courses cannot be bought.</div>');
  },

  async chats() {
    const el = document.getElementById('cc-chats'); if (!el) return;
    const s = typeof ChatAdmin !== 'undefined' ? await ChatAdmin.refreshBadge() : null;
    if (!s) { el.innerHTML = '<div class="cc-sub">Could not load.</div>'; return; }
    const pct = Math.min(100, Math.round((s.today / Math.max(50, s.today)) * 100));
    el.innerHTML = `<div class="cc-big">${Number(s.today).toLocaleString('en-NG')}</div>
      <div class="cc-sub">messages today · ${s.rooms} active rooms this week</div>
      <div class="cc-meter"><i style="width:${pct}%"></i></div>
      <div class="cc-sub" style="margin-top:8px">${s.claimsReady ? `<b style="color:var(--a-gold)">${s.claimsReady} class rep request${s.claimsReady > 1 ? 's' : ''} ready to approve</b> · ` : ''}${s.reports ? `<b style="color:var(--a-red)">${s.reports} report${s.reports > 1 ? 's' : ''} to review</b>` : 'No reports waiting'}${s.restricted ? ` · ${s.restricted} muted or banned` : ''}</div>`;
  },
};
