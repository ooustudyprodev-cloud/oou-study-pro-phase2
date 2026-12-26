/* ════════════════════════════════════════════════════════════════════════
   DeviceRequestsAdmin — v2.13.0 · "Device requests" tab.
   A student locked out by the device limit taps "Request device reset" on the login screen.
   Approve: the device that asked gets the seat and every other device is signed out.
   Dismiss: nothing changes. Any admin can see requests; only a full admin can decide.
   ════════════════════════════════════════════════════════════════════════ */
const DeviceRequestsAdmin = {
  _rows: [],
  _style: `
    .dr-list{display:flex;flex-direction:column;gap:10px}
    .dr-item{border:1px solid var(--a-border);border-radius:12px;padding:12px 14px;display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
    .dr-main{min-width:220px;flex:1}
    .dr-name{font-weight:800;font-size:0.875rem}
    .dr-code{font-family:monospace;font-size:0.75rem;color:var(--a-text-2)}
    .dr-meta{font-size:0.75rem;color:var(--a-text-3);margin-top:4px;line-height:1.5}
    .dr-note{font-size:0.7812rem;margin-top:6px;padding:6px 8px;border-radius:8px;background:var(--a-bg-2, rgba(127,127,127,.08))}
    .dr-actions{display:flex;gap:8px;align-items:center}
    .dr-st{font-size:0.6875rem;font-weight:800;text-transform:uppercase;letter-spacing:.4px}
    .dr-st.approved{color:var(--a-green)} .dr-st.dismissed{color:var(--a-text-3)}`,

  _ensureStyle() { if (!document.getElementById('dr-style')) { const s = document.createElement('style'); s.id = 'dr-style'; s.textContent = this._style; document.head.appendChild(s); } },
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _ago(t) {
    const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000));
    if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
    return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  },

  /* Load the list and update the sidebar badge (called on start, every minute, and when the tab opens). */
  async refresh() {
    const r = await CloudSync._adminRpc('admin_device_requests');
    if (!r.ok || !Array.isArray(r.data)) return false;
    this._rows = r.data;
    const n = r.data.filter(x => x.status === 'pending').length;
    const b = document.getElementById('nav-device-count');
    if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
    return true;
  },

  async render() {
    this._ensureStyle();
    const host = document.getElementById('dr-body'); if (!host) return;
    host.innerHTML = '<div class="a-card"><div style="font-size:0.75rem;color:var(--a-text-3)">Loading…</div></div>';
    if (!(await this.refresh())) { host.innerHTML = '<div class="a-card"><div style="font-size:0.75rem;color:var(--a-red)">Could not load device requests. Check your connection and try again.</div></div>'; return; }
    const full = (typeof AdminApp !== 'undefined' && AdminApp._role === 'full');
    const pending = this._rows.filter(x => x.status === 'pending'), done = this._rows.filter(x => x.status !== 'pending');
    const item = (x) => {
      const devs = (x.current_devices || []).map(d => `${this._esc(d.label || 'Unknown device')} (last used ${this._ago(d.last_seen)})`).join(', ') || 'none';
      const actions = x.status === 'pending'
        ? (full ? `<div class="dr-actions"><button class="a-btn a-btn-gold a-btn-sm" data-dr="approve" data-id="${x.id}">✓ Approve</button><button class="a-btn a-btn-outline a-btn-sm" data-dr="dismiss" data-id="${x.id}">Dismiss</button></div>`
                : '<div class="dr-meta">Only a full admin can decide.</div>')
        : `<div class="dr-st ${x.status}">${x.status}</div>`;
      return `<div class="dr-item"><div class="dr-main">
          <div class="dr-name">${this._esc(x.name || 'No name yet')}</div>
          <div class="dr-code">${this._esc(x.code)}${x.email ? ' · ' + this._esc(x.email) : ''}</div>
          <div class="dr-meta">New device: <b>${this._esc(x.label || 'Unknown device')}</b> · asked ${this._ago(x.created_at)}<br>Current device: ${devs}</div>
          ${x.note ? `<div class="dr-note">“${this._esc(x.note)}”</div>` : ''}
        </div>${actions}</div>`;
    };
    host.innerHTML = `
      <div class="a-card"><div class="a-card-title">Waiting (${pending.length})</div>
        <div style="font-size:0.75rem;color:var(--a-text-3);margin-bottom:10px">Approving moves the seat to the new device and signs the old one out. If a request looks wrong (someone sharing a code), dismiss it.</div>
        <div class="dr-list">${pending.map(item).join('') || '<div style="font-size:0.8125rem;color:var(--a-text-3)">No requests right now.</div>'}</div></div>
      ${done.length ? `<div class="a-card"><div class="a-card-title">Decided in the last 7 days</div><div class="dr-list">${done.map(item).join('')}</div></div>` : ''}`;
    host.querySelectorAll('[data-dr]').forEach(btn => btn.onclick = () => this.resolve(Number(btn.dataset.id), btn.dataset.dr, btn));
  },

  async resolve(id, action, btn) {
    if (action === 'approve' && !confirm('Move this code to the new device? The old device will be signed out.')) return;
    if (btn) btn.disabled = true;
    const r = await CloudSync._adminRpc('admin_resolve_device_request', { p_id: id, p_action: action });
    if (r.ok && r.data && r.data.ok) { toast(action === 'approve' ? '✓ Approved — the student can log in now.' : 'Request dismissed.'); }
    else { toast('⚠ Could not save that. ' + ((r.data && r.data.reason) === 'not_pending' ? 'It was already decided.' : 'Check your connection.')); }
    this.render();
  },

  start() {
    this.refresh();
    setInterval(() => { if (!document.hidden) this.refresh(); }, 60000);
  },
};
