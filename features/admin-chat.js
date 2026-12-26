/* ════════════════════════════════════════════════════════════════════════
   ChatAdmin — v2.14.0 · "Group chats" tab.
   • Reports from students (remove the message or dismiss the report)
   • Every faculty room and class room (department + level), with today's count
   • Open a room: read, remove messages, pin, mute or ban a sender, post as admin
   • Class rooms: choose the Class Rep and the Assistant Rep from that room's students
   • Muted and banned students, with "lift"
   Any admin can look; only a full admin can change things (the server checks).
   ════════════════════════════════════════════════════════════════════════ */
const ChatAdmin = {
  _rooms: [], _room: null, _filter: 'all', _q: '', _poll: null,
  _style: `
    .ca-grid{display:grid;grid-template-columns:minmax(260px,340px) 1fr;gap:14px;align-items:start}
    @media(max-width:900px){.ca-grid{grid-template-columns:1fr}}
    .ca-tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
    .ca-tools input{flex:1;min-width:160px}
    .ca-seg{display:flex;gap:4px;padding:3px;border-radius:10px;border:1px solid var(--a-border)}
    .ca-seg button{padding:6px 10px;border-radius:8px;font-size:0.75rem;font-weight:700;color:var(--a-text-2);background:none;border:0;cursor:pointer}
    .ca-seg button.on{background:var(--a-gold);color:#1b1400}
    .ca-rooms{display:flex;flex-direction:column;gap:6px;max-height:62vh;overflow:auto;padding-right:2px}
    .ca-room{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;border:1px solid var(--a-border);background:none;color:inherit;text-align:left;cursor:pointer;width:100%}
    .ca-room.on{border-color:var(--a-gold);box-shadow:0 0 0 1px var(--a-gold) inset}
    .ca-room b{display:block;font-size:0.8125rem}
    .ca-room small{display:block;font-size:0.6875rem;color:var(--a-text-3);margin-top:2px}
    .ca-room .ca-k{font-family:'JetBrains Mono',monospace;font-size:0.625rem;font-weight:600;padding:2px 6px;border-radius:6px;border:1px solid var(--a-border);color:var(--a-text-3);flex:none}
    .ca-room .ca-n{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:3px;flex:none;font-size:0.6875rem;color:var(--a-text-3)}
    .ca-room .ca-r{background:var(--a-red);color:#fff;border-radius:8px;padding:1px 6px;font-weight:800;font-size:0.625rem}
    .ca-msgs{display:flex;flex-direction:column;gap:8px;max-height:52vh;overflow:auto;padding:4px 2px}
    .ca-m{border:1px solid var(--a-border);border-radius:12px;padding:9px 11px}
    .ca-m.adm{border-color:var(--a-gold-bdr);background:var(--a-gold-bg)}
    .ca-m.rm{opacity:.55}
    .ca-m.rep{border-color:rgba(239,68,68,.45)}
    .ca-mh{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:0.75rem}
    .ca-mh b{font-size:0.7812rem}
    .ca-mh .t{margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:0.6562rem;color:var(--a-text-3)}
    .ca-tag{font-size:0.625rem;font-weight:800;padding:1px 6px;border-radius:6px;border:1px solid var(--a-border);color:var(--a-text-2)}
    .ca-tag.rep{color:#16a34a;border-color:rgba(22,163,74,.4)} .ca-tag.asst{color:#3b82f6;border-color:rgba(59,130,246,.4)} .ca-tag.admin{color:var(--a-gold);border-color:var(--a-gold-bdr)}
    .ca-tag.warn{color:var(--a-red);border-color:rgba(239,68,68,.45)}
    .ca-body{font-size:0.8438rem;margin-top:4px;white-space:pre-wrap;word-break:break-word}
    .ca-acts{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px}
    .ca-acts button{font-size:0.6875rem;padding:4px 8px}
    .ca-pin{padding:9px 11px;border-radius:12px;border:1px dashed var(--a-gold-bdr);font-size:0.7812rem;margin-bottom:10px}
    .ca-post{display:flex;gap:8px;margin-top:10px;align-items:flex-end;flex-wrap:wrap}
    .ca-post textarea{flex:1;min-width:200px;min-height:60px}
    .ca-reps{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 12px}
    .ca-seat-v{display:flex;flex-wrap:wrap;align-items:center;gap:.375rem .5rem;padding:.5rem .625rem;border:1px solid var(--a-border);border-radius:.625rem;font-size:.8125rem;min-height:2.5rem}
    .ca-seat-v small{color:var(--a-text-3);font-size:.6875rem}.ca-seat-v span{color:var(--a-text-3);font-size:.75rem}.ca-seat-v button{margin-left:auto}
    .ca-claim{padding:.75rem 0;border-top:1px solid var(--a-border)}.ca-claim:first-of-type{border-top:0}
    .ca-claim-h{font-size:.8125rem;display:flex;flex-wrap:wrap;gap:.375rem;align-items:center}
    .ca-claim-note{font-size:.75rem;color:var(--a-text-2);margin-top:.25rem;font-style:italic}
    .ca-meter{height:.375rem;border-radius:.25rem;background:rgba(140,190,255,.1);overflow:hidden;margin:.5rem 0 .375rem}.ca-meter i{display:block;height:100%;background:linear-gradient(90deg,var(--a-blue),var(--a-gold))}
    .ca-claim-f{display:flex;flex-wrap:wrap;gap:.5rem 1rem;font-size:.75rem;color:var(--a-text-3)}.ca-claim-f summary{cursor:pointer;color:var(--a-gold)}
    .ca-claim-a{display:flex;gap:.5rem;margin-top:.5rem}
    @media(max-width:560px){.ca-reps{grid-template-columns:1fr}}
    .ca-reps label{font-size:0.6875rem;font-weight:700;color:var(--a-text-3);text-transform:uppercase;letter-spacing:.5px;display:block;margin-bottom:4px}
    .ca-rpt{border:1px solid rgba(239,68,68,.35);border-radius:12px;padding:10px 12px;margin-bottom:8px}
    .ca-rpt small{color:var(--a-text-3);font-size:0.7188rem}
    .ca-empty{font-size:0.7812rem;color:var(--a-text-3);padding:8px 2px}`,

  _ensureStyle() { if (!document.getElementById('ca-style')) { const s = document.createElement('style'); s.id = 'ca-style'; s.textContent = this._style; document.head.appendChild(s); } },
  _esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); },
  _full() { return typeof AdminApp !== 'undefined' && AdminApp._role === 'full'; },
  _toast(m) { if (typeof toast === 'function') toast(m); },
  _time(t) { const d = new Date(t); return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); },
  async _rpc(fn, args) { return CloudSync._adminRpc(fn, args); },

  /* sidebar badge = open reports */
  async refreshBadge() {
    const r = await this._rpc('chat_admin_stats');
    if (!r.ok || !r.data) return null;
    const b = document.getElementById('nav-chat-count');
    const cl = await this._rpc('chat_admin_rep_claims');
    const ready = (cl.ok && Array.isArray(cl.data)) ? cl.data.filter(x => x.status === 'ready').length : 0;
    r.data.claimsReady = ready;
    const n = (r.data.reports || 0) + ready;
    if (b) { b.textContent = n; b.style.display = n ? '' : 'none'; }
    return r.data;
  },
  start() { this.refreshBadge(); setInterval(() => { if (!document.hidden) this.refreshBadge(); }, 60000); },

  async render() {
    this._ensureStyle();
    const host = document.getElementById('ca-body'); if (!host) return;
    host.innerHTML = `
      <div id="ca-claims"></div>
      <div id="ca-reports"></div>
      <div class="ca-grid">
        <div class="a-card">
          <div class="a-card-title">Rooms</div>
          <div class="ca-tools">
            <input class="a-inp" id="ca-q" placeholder="Search a faculty, department or level" value="${this._esc(this._q)}">
            <div class="ca-seg" id="ca-seg">${['all', 'faculty', 'class'].map(k => `<button type="button" data-k="${k}" class="${this._filter === k ? 'on' : ''}">${k === 'all' ? 'All' : k === 'faculty' ? 'Faculty' : 'Class'}</button>`).join('')}</div>
          </div>
          <div class="ca-rooms" id="ca-rooms"><div class="ca-empty">Loading…</div></div>
        </div>
        <div class="a-card" id="ca-room"><div class="ca-empty">Pick a room to read it and moderate it.</div></div>
      </div>
      <div class="a-card" style="margin-top:14px"><div class="a-card-title">Muted and banned students</div><div id="ca-restr"><div class="ca-empty">Loading…</div></div></div>`;
    document.getElementById('ca-q').addEventListener('input', e => { this._q = e.target.value; this.drawRooms(); });
    document.querySelectorAll('#ca-seg button').forEach(b => b.addEventListener('click', () => { this._filter = b.dataset.k; document.querySelectorAll('#ca-seg button').forEach(x => x.classList.toggle('on', x === b)); this.drawRooms(); }));
    await Promise.all([this.loadRooms(), this.loadReports(), this.loadRestrictions(), this.loadClaims()]);
    if (this._room) this.openRoom(this._room);
    clearInterval(this._poll);
    this._poll = setInterval(() => {
      if (document.hidden || typeof AdminApp === 'undefined' || AdminApp._activeTab !== 'chats') return;
      if (this._room) this.openRoom(this._room, true);
    }, 8000);
  },

  async loadRooms() {
    const r = await this._rpc('chat_admin_rooms');
    if (!r.ok) { document.getElementById('ca-rooms').innerHTML = '<div class="ca-empty" style="color:var(--a-red)">Could not load rooms.</div>'; return; }
    this._rooms = r.data || []; this.drawRooms();
  },
  drawRooms() {
    const el = document.getElementById('ca-rooms'); if (!el) return;
    const q = this._q.trim().toLowerCase();
    const rows = this._rooms.filter(r => (this._filter === 'all' || r.kind === this._filter) && (!q || (r.title + ' ' + r.room).toLowerCase().includes(q)))
      .sort((a, b) => (b.reports - a.reports) || (String(b.last || '').localeCompare(String(a.last || ''))) || a.title.localeCompare(b.title));
    el.innerHTML = rows.length ? rows.map(r => `
      <button type="button" class="ca-room ${this._room === r.room ? 'on' : ''}" data-room="${this._esc(r.room)}">
        <span class="ca-k">${r.kind === 'faculty' ? 'FAC' : this._esc(r.room.split(':')[1])}</span>
        <span style="min-width:0"><b>${this._esc(r.title)}</b><small>${r.members} members${r.kind === 'class' ? ` · Rep: ${this._esc((r.reps.rep && r.reps.rep.name) || '—')}` : ''}</small></span>
        <span class="ca-n">${r.reports ? `<span class="ca-r">${r.reports} report${r.reports > 1 ? 's' : ''}</span>` : ''}<span>${r.today} today</span></span>
      </button>`).join('') : '<div class="ca-empty">No rooms match.</div>';
    el.querySelectorAll('.ca-room').forEach(b => b.addEventListener('click', () => { this._room = b.dataset.room; this.drawRooms(); this.openRoom(b.dataset.room); }));
  },

  async loadReports() {
    const el = document.getElementById('ca-reports'); if (!el) return;
    const r = await this._rpc('chat_admin_reports');
    const rows = (r.ok && r.data) || [];
    const b = document.getElementById('nav-chat-count'); if (b) { b.textContent = rows.length; b.style.display = rows.length ? '' : 'none'; }
    if (!rows.length) { el.innerHTML = ''; return; }
    const full = this._full();
    el.innerHTML = `<div class="a-card" style="margin-bottom:14px"><div class="a-card-title">Reports waiting · ${rows.length}</div>${rows.map(x => `
      <div class="ca-rpt">
        <div><b>${this._esc(x.sender)}</b> in ${this._esc(x.title)} <small>· reported by ${this._esc(x.reporter)} · ${this._time(x.at)}</small></div>
        <div class="ca-body">${this._esc(x.body || '(already removed)')}</div>
        ${x.reason ? `<small>Reason: ${this._esc(x.reason)}</small>` : ''}
        ${full ? `<div class="ca-acts"><button class="a-btn a-btn-sm" style="background:var(--a-red);color:#fff" data-rr="${x.id}" data-a="remove">Remove message</button><button class="a-btn a-btn-outline a-btn-sm" data-rr="${x.id}" data-a="dismiss">Dismiss</button>${x.senderCode ? `<button class="a-btn a-btn-outline a-btn-sm" data-mute="${this._esc(x.senderCode)}">Mute 24 h</button>` : ''}<button class="a-btn a-btn-outline a-btn-sm" data-open="${this._esc(x.room)}">Open room</button></div>` : ''}
      </div>`).join('')}</div>`;
    el.querySelectorAll('[data-rr]').forEach(btn => btn.addEventListener('click', async () => {
      const res = await this._rpc('chat_admin_resolve_report', { p_id: Number(btn.dataset.rr), p_action: btn.dataset.a });
      this._toast(res.ok ? (btn.dataset.a === 'remove' ? 'Message removed' : 'Report dismissed') : 'Could not update the report');
      this.loadReports(); this.loadRooms(); if (this._room) this.openRoom(this._room, true);
    }));
    el.querySelectorAll('[data-mute]').forEach(btn => btn.addEventListener('click', () => this.restrict(btn.dataset.mute, 'mute', 24)));
    el.querySelectorAll('[data-open]').forEach(btn => btn.addEventListener('click', () => { this._room = btn.dataset.open; this.drawRooms(); this.openRoom(this._room); }));
  },

  async loadRestrictions() {
    const el = document.getElementById('ca-restr'); if (!el) return;
    const r = await this._rpc('chat_admin_restrictions');
    const rows = (r.ok && r.data) || [];
    el.innerHTML = rows.length ? rows.map(x => `
      <div class="ca-m" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px">
        <span class="ca-tag warn">${x.kind === 'ban' ? 'BANNED' : 'MUTED'}</span>
        <b style="font-size:0.8125rem">${this._esc(x.name)}</b><span style="font-family:'JetBrains Mono',monospace;font-size:0.6875rem;color:var(--a-text-3)">${this._esc(x.code)} · ${this._esc(x.dept || '')} ${this._esc(x.level || '')}</span>
        <span style="font-size:0.7188rem;color:var(--a-text-3)">${x.until ? 'until ' + this._time(x.until) : 'until lifted'}${x.reason ? ' · ' + this._esc(x.reason) : ''}</span>
        ${this._full() ? `<button class="a-btn a-btn-outline a-btn-sm" style="margin-left:auto" data-lift="${this._esc(x.code)}">Lift</button>` : ''}
      </div>`).join('') : '<div class="ca-empty">Nobody is muted or banned.</div>';
    el.querySelectorAll('[data-lift]').forEach(b => b.addEventListener('click', () => this.restrict(b.dataset.lift, 'clear')));
  },

  async restrict(code, kind, hours) {
    if (!this._full()) return;
    if (kind === 'ban' && !confirm('Ban this student from all group chats until you lift it?')) return;
    const r = await this._rpc('chat_admin_restrict', { p_code: code, p_kind: kind, p_hours: hours || null, p_reason: null });
    this._toast(r.ok ? (kind === 'clear' ? 'Restriction lifted' : kind === 'ban' ? 'Banned from group chats' : `Muted for ${hours} hours`) : 'Could not update');
    this.loadRestrictions(); if (this._room) this.openRoom(this._room, true);
  },

  async openRoom(room, quiet) {
    const host = document.getElementById('ca-room'); if (!host) return;
    if (!quiet) host.innerHTML = '<div class="ca-empty">Loading…</div>';
    const r = await this._rpc('chat_admin_fetch', { p_room: room });
    if (room !== this._room) return;
    if (!r.ok) { host.innerHTML = '<div class="ca-empty" style="color:var(--a-red)">Could not load this room.</div>'; return; }
    const d = r.data, full = this._full(), meta = this._rooms.find(x => x.room === room) || { reps: {}, members: 0 };
    const box = host.querySelector('.ca-msgs'); const keepScroll = quiet && box ? box.scrollTop : null; const atBottom = box ? box.scrollHeight - box.scrollTop - box.clientHeight < 80 : true;
    const draft = host.querySelector('#ca-post-txt') ? host.querySelector('#ca-post-txt').value : '';
    if (quiet && host.dataset.sig === JSON.stringify([d.messages.map(m => [m.id, m.removed, m.reports, m.restricted]), d.pin && d.pin.id])) return;
    host.dataset.sig = JSON.stringify([d.messages.map(m => [m.id, m.removed, m.reports, m.restricted]), d.pin && d.pin.id]);
    const roleTag = x => x === 'rep' ? '<span class="ca-tag rep">CLASS REP</span>' : x === 'asst' ? '<span class="ca-tag asst">ASST. REP</span>' : x === 'admin' ? '<span class="ca-tag admin">ADMIN</span>' : '';
    host.innerHTML = `
      <div class="a-card-title" style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><span>${this._esc(d.title)}</span><span style="font-family:'JetBrains Mono',monospace;font-size:0.6875rem;color:var(--a-text-3)">${meta.members} members · ${d.kind === 'faculty' ? 'faculty room' : 'class room'}</span></div>
      ${d.kind === 'class' ? `<div class="ca-reps">
        ${['rep', 'asst'].map(role => { const h = (meta.reps || {})[role]; return `<div class="ca-seat"><label>${role === 'rep' ? 'Class Rep' : 'Assistant Rep'}</label>
          <div class="ca-seat-v">${h ? `<b>${this._esc(h.name)}</b><small>${this._esc(h.code)}</small>${full ? `<button class="a-btn a-btn-outline a-btn-sm" type="button" data-unseat="${role}">Remove</button>` : ''}` : '<span>Not chosen · the class nominates and confirms in the chat</span>'}</div></div>`; }).join('')}
      </div>` : ''}
      ${d.pin ? `<div class="ca-pin">📌 <b>Pinned</b> · ${this._esc(d.pin.body)} ${full ? '<button class="a-btn a-btn-outline a-btn-sm" id="ca-unpin" style="margin-left:6px">Unpin</button>' : ''}</div>` : ''}
      <div class="ca-msgs">${d.messages.length ? d.messages.map(m => `
        <div class="ca-m ${m.role === 'admin' ? 'adm' : ''} ${m.removed ? 'rm' : ''} ${m.reports ? 'rep' : ''}">
          <div class="ca-mh"><b>${this._esc(m.name)}</b>${m.alias ? `<span style="color:var(--a-text-3)">~ ${this._esc(m.alias)}</span>` : ''}${roleTag(m.role)}${m.dept ? `<span class="ca-tag">${this._esc(m.dept)} ${this._esc(m.level || '')}</span>` : ''}${m.restricted ? `<span class="ca-tag warn">${m.restricted.toUpperCase()}D</span>` : ''}${m.reports ? `<span class="ca-tag warn">${m.reports} REPORT${m.reports > 1 ? 'S' : ''}</span>` : ''}<span class="t">${this._time(m.at)}</span></div>
          <div class="ca-body">${m.removed ? `<i>Removed${m.deleted_by ? ' by ' + this._esc(m.deleted_by) : ''}:</i> ` : ''}${this._esc(m.body)}</div>
          ${full && !m.removed ? `<div class="ca-acts">
            <button class="a-btn a-btn-outline a-btn-sm" data-pin="${m.id}">Pin</button>
            <button class="a-btn a-btn-outline a-btn-sm" data-del="${m.id}">Remove</button>
            ${m.code ? `<button class="a-btn a-btn-outline a-btn-sm" data-mute="${this._esc(m.code)}">Mute 24 h</button><button class="a-btn a-btn-outline a-btn-sm" data-mute7="${this._esc(m.code)}">Mute 7 days</button><button class="a-btn a-btn-outline a-btn-sm" style="color:var(--a-red)" data-ban="${this._esc(m.code)}">Ban</button>` : ''}
          </div>` : ''}
        </div>`).join('') : '<div class="ca-empty">No messages in the last 4 months.</div>'}</div>
      ${full ? `<div class="ca-post"><textarea class="a-inp" id="ca-post-txt" maxlength="1000" placeholder="Post an announcement to this room as admin"></textarea>
        <label style="font-size:0.75rem;display:flex;gap:6px;align-items:center"><input type="checkbox" id="ca-post-pin"> Pin it</label>
        <button class="a-btn a-btn-gold" id="ca-post-go">Post</button></div>` : ''}`;
    const nb = host.querySelector('.ca-msgs');
    if (keepScroll != null && !atBottom) nb.scrollTop = keepScroll; else nb.scrollTop = nb.scrollHeight;
    if (draft && host.querySelector('#ca-post-txt')) host.querySelector('#ca-post-txt').value = draft;
    host.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => { const x = await this._rpc('chat_admin_delete', { p_msg: Number(b.dataset.del) }); this._toast(x.ok ? 'Message removed' : 'Could not remove'); this.openRoom(room, true); this.loadReports(); }));
    host.querySelectorAll('[data-pin]').forEach(b => b.addEventListener('click', async () => { const x = await this._rpc('chat_admin_pin', { p_room: room, p_msg: Number(b.dataset.pin) }); this._toast(x.ok ? 'Pinned' : 'Could not pin'); this.openRoom(room, true); }));
    host.querySelectorAll('[data-mute]').forEach(b => b.addEventListener('click', () => this.restrict(b.dataset.mute, 'mute', 24)));
    host.querySelectorAll('[data-mute7]').forEach(b => b.addEventListener('click', () => this.restrict(b.dataset.mute7, 'mute', 168)));
    host.querySelectorAll('[data-ban]').forEach(b => b.addEventListener('click', () => this.restrict(b.dataset.ban, 'ban')));
    const up = host.querySelector('#ca-unpin'); if (up) up.addEventListener('click', async () => { await this._rpc('chat_admin_pin', { p_room: room, p_msg: null }); this.openRoom(room, true); });
    const go = host.querySelector('#ca-post-go');
    if (go) go.addEventListener('click', async () => {
      const t = host.querySelector('#ca-post-txt').value.trim(); if (!t) return;
      go.disabled = true;
      const x = await this._rpc('chat_admin_post', { p_room: room, p_body: t, p_pin: host.querySelector('#ca-post-pin').checked });
      go.disabled = false;
      if (x.ok && x.data && x.data.ok) { host.querySelector('#ca-post-txt').value = ''; this._toast('Posted'); host.dataset.sig = ''; this.openRoom(room, true); this.loadRooms(); }
      else this._toast('Could not post');
    });
    host.querySelectorAll('[data-unseat]').forEach(b => b.addEventListener('click', async () => {
      const role = b.dataset.unseat; if (!confirm(`Remove the ${role === 'rep' ? 'Class Rep' : 'Assistant Rep'} of this class? The class will need to nominate and confirm again.`)) return;
      const x = await this._rpc('chat_admin_set_role', { p_room: room, p_role: role, p_code: null });
      this._toast(x.ok && x.data && x.data.ok ? 'Removed' : 'Could not remove');
      await this.loadRooms(); host.dataset.sig = ''; this.openRoom(room, true);
    }));
  },

  /* Class rep claims: a student nominates themself, classmates confirm, the admin approves */
  async loadClaims() {
    const el = document.getElementById('ca-claims'); if (!el) return;
    const r = await this._rpc('chat_admin_rep_claims');
    const rows = (r.ok && Array.isArray(r.data)) ? r.data : [];
    if (!rows.length) { el.innerHTML = ''; return; }
    const full = this._full();
    el.innerHTML = `<div class="a-card"><div class="a-card-title">Class rep requests <span class="ca-tag">${rows.filter(x => x.status === 'ready').length} ready</span></div>
      <div style="font-size:.75rem;color:var(--a-text-3);margin:-.375rem 0 .625rem">A student says they are the class rep. Classmates confirm it in the class chat. You can approve once enough of them have confirmed.</div>
      ${rows.map(x => { const n = x.voters.length, ok = n >= x.need; return `<div class="ca-claim">
        <div class="ca-claim-h"><b>${this._esc(x.name)}</b> <span class="ca-tag ${x.role}">${x.role === 'rep' ? 'CLASS REP' : 'ASST. REP'}</span> <span style="color:var(--a-text-3)">${this._esc(x.title)} · ${this._esc(x.code)}</span></div>
        ${x.note ? `<div class="ca-claim-note">"${this._esc(x.note)}"</div>` : ''}
        <div class="ca-meter"><i style="width:${Math.min(100, Math.round(n / x.need * 100))}%"></i></div>
        <div class="ca-claim-f"><span>${n} of ${x.need} classmates confirmed${x.current ? ` · now held by ${this._esc(x.current)}` : ''}</span>
          ${n ? `<details><summary>Who confirmed</summary>${x.voters.map(v => `${this._esc(v.name)} <small>${this._esc(v.code)}</small>`).join('<br>')}</details>` : ''}</div>
        ${full ? `<div class="ca-claim-a"><button class="a-btn a-btn-gold a-btn-sm" type="button" data-cl="${x.id}" data-a="approve" ${ok ? '' : 'disabled title="Needs more confirmations"'}>Approve</button><button class="a-btn a-btn-outline a-btn-sm" type="button" data-cl="${x.id}" data-a="reject">Reject</button></div>` : ''}
      </div>`; }).join('')}</div>`;
    el.querySelectorAll('[data-cl]').forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.a === 'approve' && !confirm('Approve this student as the representative of their class?')) return;
      const x = await this._rpc('chat_admin_rep_decide', { p_id: Number(b.dataset.cl), p_action: b.dataset.a });
      const d = x.ok && x.data;
      this._toast(d && d.ok ? (b.dataset.a === 'approve' ? 'Approved. The role now shows in the class chat.' : 'Request rejected') : d && d.error === 'not_enough' ? `Needs ${d.need} confirmations (has ${d.votes})` : 'Could not update');
      this.loadClaims(); this.loadRooms(); this.refreshBadge();
    }));
  },

};
