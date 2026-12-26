/* ════════════════════════════════════════════════════════════════════════
   ReadinessAdmin — v2.15.0 · which department + level can be paid for.
   Payment is open only where at least one course of that level has content
   uploaded (notes, textbook or questions). The admin can open a level by hand.
   The server enforces the same rule in self-serve-start, so this screen is
   only a view of it.
   ════════════════════════════════════════════════════════════════════════ */
const ReadinessAdmin = {
  _rows: [], _filter: 'attention', _q: '',
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _toast(m) { if (typeof toast === 'function') toast(m); },

  async refresh() {
    const r = await CloudSync._adminRpc('admin_sales_readiness');
    if (!r.ok || !Array.isArray(r.data)) return false;
    this._rows = r.data;
    const bad = this._rows.filter(x => !x.open && x.students > 0).length;
    const b = document.getElementById('nav-ready-count');
    if (b) { b.textContent = bad; b.style.display = bad ? '' : 'none'; }
    return true;
  },
  summary() {
    const rows = this._rows, open = rows.filter(x => x.open);
    return { open: open.length, withCourses: rows.filter(x => x.total > 0).length, emptyPaid: rows.filter(x => !x.open && x.students > 0).length,
      byHand: rows.filter(x => x.override && x.ready === 0).length };
  },

  async render() {
    const host = document.getElementById('rd-body'); if (!host) return;
    host.innerHTML = '<div class="a-card"><div style="font-size:.8125rem;color:var(--a-text-3)">Loading…</div></div>';
    if (!(await this.refresh())) { host.innerHTML = '<div class="a-card"><div style="font-size:.8125rem;color:var(--a-red)">Could not load. Check your connection and try again.</div></div>'; return; }
    const s = this.summary();
    host.innerHTML = `
      <style>
        .rd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr));gap:.75rem;margin-bottom:1rem}
        .rd-kpis div{padding:.75rem .875rem;border-radius:.875rem;background:rgba(140,190,255,.05);border:1px solid var(--a-border)}
        .rd-kpis small{display:block;font:600 .6875rem 'JetBrains Mono',monospace;color:var(--a-text-3);text-transform:uppercase;letter-spacing:.04em}
        .rd-kpis b{font:800 1.375rem Sora,Inter,sans-serif;color:var(--a-navy)}
        .rd-bar{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin-bottom:.75rem}
        .rd-bar input{flex:1 1 12rem;min-width:0}
        .rd-seg{display:inline-flex;gap:.25rem;padding:.1875rem;border-radius:.75rem;border:1px solid var(--a-border);flex-wrap:wrap}
        .rd-seg button{border:0;background:none;color:var(--a-text-2);font:600 .75rem Inter,sans-serif;padding:.375rem .75rem;border-radius:.5625rem;cursor:pointer}
        .rd-seg button.on{background:var(--a-gold);color:#1b1400}
        .rd-fac{font:700 .75rem 'JetBrains Mono',monospace;color:var(--a-text-3);text-transform:uppercase;letter-spacing:.05em;margin:1rem 0 .375rem}
        .rd-row{display:flex;flex-wrap:wrap;gap:.5rem .75rem;align-items:center;padding:.625rem 0;border-top:1px solid var(--a-border)}
        .rd-row .rd-n{flex:1 1 12rem;min-width:0}
        .rd-row .rd-n b{display:block;font-size:.875rem;color:var(--a-text-1)}
        .rd-row .rd-n small{font-size:.75rem;color:var(--a-text-3)}
        .rd-chip{font:700 .6875rem Inter,sans-serif;padding:.1875rem .5rem;border-radius:.5rem;white-space:nowrap}
        .rd-chip.ok{background:var(--a-green-bg);color:var(--a-green)} .rd-chip.no{background:var(--a-red-bg);color:var(--a-red)} .rd-chip.hand{background:var(--a-gold-bg);color:var(--a-gold)}
        .rd-warn{font-size:.75rem;color:var(--a-red);font-weight:600;width:100%}
        .rd-empty{font-size:.8125rem;color:var(--a-text-3);padding:1rem 0}
      </style>
      <div class="a-card">
        <div class="rd-kpis">
          <div><small>Open for payment</small><b>${s.open}</b></div>
          <div><small>Have courses listed</small><b>${s.withCourses}</b></div>
          <div><small>Students but no content</small><b style="color:${s.emptyPaid ? 'var(--a-red)' : 'inherit'}">${s.emptyPaid}</b></div>
          <div><small>Opened by hand</small><b>${s.byHand}</b></div>
        </div>
        <div style="font-size:.8125rem;color:var(--a-text-2);line-height:1.5">Payment opens by itself once at least one course of a level has notes, a textbook or questions uploaded. Until then the purchase screen shows "courses coming soon" and the server refuses the payment.</div>
      </div>
      <div class="a-card">
        <div class="rd-bar">
          <input class="a-inp" id="rd-q" placeholder="Search a department or faculty" value="${this._esc(this._q)}">
          <div class="rd-seg" id="rd-seg">
            ${[['attention', 'Needs attention'], ['closed', 'Closed'], ['open', 'Open'], ['all', 'All']].map(([k, t]) => `<button type="button" data-f="${k}" class="${this._filter === k ? 'on' : ''}">${t}</button>`).join('')}
          </div>
        </div>
        <div id="rd-list"></div>
      </div>`;
    document.getElementById('rd-q').oninput = e => { this._q = e.target.value; this.drawList(); };
    document.querySelectorAll('#rd-seg button').forEach(b => b.onclick = () => { this._filter = b.dataset.f; document.querySelectorAll('#rd-seg button').forEach(x => x.classList.toggle('on', x === b)); this.drawList(); });
    this.drawList();
  },

  drawList() {
    const el = document.getElementById('rd-list'); if (!el) return;
    const q = this._q.trim().toLowerCase();
    const f = this._filter;
    const rows = this._rows.filter(x => {
      if (q && !(`${x.name} ${x.dept} ${x.faculty || ''} ${x.level}`.toLowerCase().includes(q))) return false;
      if (f === 'open') return x.open;
      if (f === 'closed') return !x.open;
      if (f === 'attention') return (!x.open && (x.total > 0 || x.students > 0)) || (x.override && x.ready === 0);
      return true;
    });
    if (!rows.length) { el.innerHTML = `<div class="rd-empty">${f === 'attention' ? 'Nothing needs attention.' : 'Nothing matches.'}</div>`; return; }
    let fac = '', html = '';
    rows.slice(0, 300).forEach(x => {
      if ((x.faculty || 'No faculty') !== fac) { fac = x.faculty || 'No faculty'; html += `<div class="rd-fac">${this._esc(fac)}</div>`; }
      const chip = x.ready > 0 ? '<span class="rd-chip ok">Open</span>' : x.override ? '<span class="rd-chip hand">Open by hand</span>' : '<span class="rd-chip no">Closed</span>';
      const btn = x.ready > 0 ? '' : x.override
        ? `<button class="a-btn a-btn-outline a-btn-sm" type="button" data-k="${this._esc(x.dept)}|${x.level}|0">Close again</button>`
        : `<button class="a-btn a-btn-outline a-btn-sm" type="button" data-k="${this._esc(x.dept)}|${x.level}|1">Open anyway</button>`;
      html += `<div class="rd-row"><div class="rd-n"><b>${this._esc(x.name)} · ${x.level}</b><small>${x.total ? `${x.ready} of ${x.total} course${x.total === 1 ? '' : 's'} have content` : 'No courses listed for this level'} · ${x.students} student${x.students === 1 ? '' : 's'}</small></div>${chip}${btn}
        ${!x.open && x.students > 0 ? '<div class="rd-warn">Students already have codes here, but there is nothing for them to study yet.</div>' : ''}
        ${x.override && x.ready === 0 ? '<div class="rd-warn">Opened by hand with no content. Buyers will pay for an empty course list.</div>' : ''}</div>`;
    });
    if (rows.length > 300) html += `<div class="rd-empty">Showing 300 of ${rows.length}. Search to narrow the list.</div>`;
    el.innerHTML = html;
    el.querySelectorAll('button[data-k]').forEach(b => b.onclick = () => this.setOverride(...b.dataset.k.split('|')));
  },

  async setOverride(dept, level, on) {
    on = on === '1';
    if (on && !confirm(`Open payment for ${dept} ${level} even though no course has content yet? Buyers will pay for an empty course list.`)) return;
    const r = await CloudSync._adminRpc('admin_set_sales_override', { p_dept: dept, p_level: level, p_on: on });
    if (!r.ok || !r.data || !r.data.ok) { this._toast('Could not save. Only a full admin can change this.'); return; }
    this._toast(on ? `Payment opened for ${dept} ${level}.` : `Payment closed again for ${dept} ${level}.`);
    this.render();
  },
  start() { this.refresh(); },
};
