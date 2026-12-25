/* ════════════════════════════════════════════════════════════════════════
   GroupChat — v2.14.0 · student group chats.
   Two permanent rooms per student, decided by the server from the study code:
     • the faculty room (every department and level in the faculty)
     • the class room (own department and own level only)
   Text only. Real name always shows; a group tag (alias) per room is optional.
   Class Rep and Assistant Rep (asked for by the student, confirmed by 5-10 classmates,
   approved by the admin) can pin and remove messages in
   their class room and are not slowed down. Slow mode: 30 seconds.
   The server keeps messages for 4 months. Everything goes through chat_* RPCs.
   ════════════════════════════════════════════════════════════════════════ */
const GroupChat = {
  SEEN_KEY: 'oou_chat_seen_v1',
  _rooms: [], _room: null, _data: null, _poll: null, _listPoll: null, _wait: 0, _waitT: null, _busy: false, _sig: '',

  _code() { return (typeof App!=="undefined" && App.state.user && App.state.user.code) || null; },
  _esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  async _rpc(fn, args) {
    const cs = typeof CloudSync!=="undefined" ? CloudSync : null;
    if (!cs || !cs._sb || cs._dead) return { error: 'offline' };
    try {
      const { data, error } = await cs._withTimeout(cs._sb.rpc(fn, args), 12000);
      if (error) {
        const m = String(error.message || '');
        return { error: /expired|banned|locked|not_member/.test(m) ? m.match(/expired|banned|locked|not_member/)[0] : 'error' };
      }
      return { data };
    } catch (e) { return { error: 'offline' }; }
  },
  _seen() { try { return JSON.parse(localStorage.getItem(this.SEEN_KEY) || '{}'); } catch (e) { return {}; } },
  _markSeen(room, id) { if (!id) return; const s = this._seen(); if ((s[room] || 0) < id) { s[room] = id; localStorage.setItem(this.SEEN_KEY, JSON.stringify(s)); } },
  _time(at) {
    const d = new Date(at), now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  },
  _initials(t) { return String(t || '').replace(/^Faculty of /i, '').split(/[\s·]+/).filter(w => /^[A-Za-z0-9]/.test(w) && !/^(and|of|the)$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase(); },
  _avatar(r) {
    if (r.kind === 'class') { const p = String(r.room).split(':'); return `${this._esc(p[1] || '')}<small>${this._esc(p[2] || '')}</small>`; }
    return this._esc(this._initials(r.title));
  },
  _roleTag(r) { return r === 'rep' ? '<span class="gc-role rep">Class Rep</span>' : r === 'asst' ? '<span class="gc-role asst">Asst. Rep</span>' : r === 'admin' ? '<span class="gc-role adm">Admin</span>' : ''; },
  _errText(e) {
    return ({ expired: 'Your access has expired, so group chats are closed for this code.', banned: 'You have been removed from group chats by the admin.',
      locked: 'Student access is paused by the admin right now.', not_member: 'This room is not for your department or level.', offline: 'You are offline. Chats will load when you reconnect.' })[e] || 'Could not load chats. Try again shortly.';
  },

  /* ── screen ── */
  mount() {
    if (document.getElementById('s-chat')) return;
    const el = document.createElement('div');
    el.id = 's-chat'; el.className = 'screen';
    el.innerHTML = `
      <header class="app-header"><div class="hdr-inner">
        <div class="hdr-brand">
          <button class="gc-back" id="gc-back" type="button" aria-label="Back" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></button>
          <div class="hdr-seal" id="gc-seal">OOU</div>
          <div><div class="hdr-title" id="gc-title">Group <em>Chats</em></div><div class="hdr-subtitle" id="gc-sub">Your faculty and your class</div></div>
        </div>
        <div class="hdr-actions"><button class="gc-ibtn" id="gc-info" type="button" aria-label="Room info and group tag" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/></svg></button></div>
      </div></header>
      <div class="gc-list" id="gc-list"><div class="gc-empty">Loading your rooms…</div></div>
      <div class="gc-room" id="gc-room" hidden>
        <div class="gc-pin" id="gc-pin" hidden></div>
        <div class="gc-claims" id="gc-claims" hidden></div>
        <div class="gc-msgs" id="gc-msgs"></div>
        <div class="gc-compose" id="gc-compose">
          <div class="gc-slow" id="gc-slow" hidden></div>
          <div class="gc-bar">
            <textarea id="gc-input" rows="1" maxlength="1000" placeholder="Message"></textarea>
            <button id="gc-send" type="button" aria-label="Send"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg></button>
          </div>
        </div>
      </div>
      <div class="gc-sheet-bg" id="gc-sheet-bg" hidden></div>
      <div class="gc-sheet" id="gc-sheet" hidden></div>
      <nav class="btm-nav" id="gc-nav">
        <button class="bn-btn" data-target="s-dash" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>Home</button>
        <button class="bn-btn active" data-target="s-chat" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14.5h4.5"/></svg>Chats</button>
        <button class="bn-btn" data-target="s-prof" type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>Profile</button>
      </nav>`;
    const anchor = document.getElementById('s-prof');
    anchor.parentNode.insertBefore(el, anchor.nextSibling);
    el.querySelectorAll('.bn-btn[data-target]').forEach(b => b.addEventListener('click', () => Router.go(b.dataset.target)));
    document.getElementById('gc-back').addEventListener('click', () => this.closeRoom());
    document.getElementById('gc-info').addEventListener('click', () => this.openTagSheet());
    const sendBtn = document.getElementById('gc-send');
    sendBtn.addEventListener('click', () => this.send());
    /* keep the keyboard open when Send is tapped (the box keeps focus) */
    sendBtn.addEventListener('pointerdown', e => e.preventDefault());
    sendBtn.addEventListener('mousedown', e => e.preventDefault());
    /* the room height follows the visible area, so the phone keyboard never hides the message box */
    if (window.visualViewport) {
      const fit = () => {
        const sc = document.getElementById('s-chat'); if (!sc) return;
        sc.style.setProperty('--gc-h', Math.round(window.visualViewport.height) + 'px');
        if (this._room) { const box = document.getElementById('gc-msgs'); if (box && document.activeElement && document.activeElement.id === 'gc-input') box.scrollTop = box.scrollHeight; }
      };
      window.visualViewport.addEventListener('resize', fit); fit();
    }
    const inp = document.getElementById('gc-input');
    inp.addEventListener('input', () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 120) + 'px'; });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width:700px)').matches) { e.preventDefault(); this.send(); } });
    document.getElementById('gc-sheet-bg').addEventListener('click', () => this.closeSheet());
    document.getElementById('gc-msgs').addEventListener('click', e => {
      const m = e.target.closest('.gc-m[data-id]'); if (m && !e.target.closest('a')) this.openMsgSheet(Number(m.dataset.id));
    });
    document.getElementById('gc-pin').addEventListener('click', () => {
      const p = this._data && this._data.pin; if (!p) return;
      const t = document.querySelector(`.gc-m[data-id="${p.id}"]`); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1400); }
    });
    Router.onEnter('s-chat', () => { this._room ? this.refresh() : this.loadRooms(); });
    const go = Router.go.bind(Router);
    Router.go = id => { if (id !== 's-chat' && this._room) this.closeRoom(); return go(id); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Router.current === 's-chat' && this._room) this.refresh(); });
  },

  /* ── room list ── */
  async loadRooms() {
    const code = this._code(); const list = document.getElementById('gc-list'); if (!code || !list) return;
    const r = await this._rpc('chat_my_rooms', { p_code: code });
    if (r.error) { list.innerHTML = `<div class="gc-empty">${this._esc(this._errText(r.error))}</div>`; return; }
    this._rooms = (r.data && r.data.rooms) || [];
    this._me = r.data && r.data.me;
    this.renderRooms(); this.updateBadge();
  },
  renderRooms() {
    const list = document.getElementById('gc-list'); const seen = this._seen();
    if (!this._rooms.length) { list.innerHTML = '<div class="gc-empty">No rooms yet. Your department needs a faculty set by the admin.</div>'; return; }
    const lvl = this._esc((this._me && this._me.level) || 'your level');
    list.innerHTML = `<div class="gc-how"><b>How to start a conversation</b>
        <ol><li>Tap a room below.</li><li>Type your message in the box at the bottom.</li><li>Press the send arrow. Everyone in that room sees it.</li></ol>
        <small>Faculty room: every department in your faculty. Class room: only ${lvl} students in your department.</small>
        <button type="button" class="gc-invite" data-invite="">Invite classmates</button></div>` +
      this._rooms.map(r => {
        const last = r.last, unread = last && last.id > (seen[r.room] || 0) && last.name;
        const prev = last ? (last.body == null ? '<i>Message removed</i>' : `<b>${this._esc(last.name)}:</b> ${this._esc(last.body)}`) : 'No messages yet. Say hello.';
        return `<button class="gc-roomrow" type="button" data-room="${this._esc(r.room)}">
          <div class="gc-av ${r.kind}">${this._avatar(r)}</div>
          <div class="gc-rt"><div class="gc-rn">${this._esc(r.title)}</div>
            <div class="gc-rk">${r.kind === 'faculty' ? 'Faculty room · all departments' : 'Class room · your level only'} · ${r.members} ${r.members === 1 ? 'member' : 'members'}${r.myRole ? ' · ' + (r.myRole === 'rep' ? 'You are Class Rep' : 'You are Asst. Rep') : ''}</div>
            <div class="gc-rp">${prev}</div></div>
          <div class="gc-rm">${last ? `<span>${this._time(last.at)}</span>` : ''}${unread ? '<em>new</em>' : ''}<i class="gc-go">Open ›</i></div>
        </button>`;
      }).join('');
    list.querySelectorAll('.gc-roomrow').forEach(b => b.addEventListener('click', () => this.openRoom(b.dataset.room)));
    list.querySelectorAll('[data-invite]').forEach(b => b.addEventListener('click', () => this.invite(b.dataset.invite)));
  },
  /* v2.16.0: a room only comes alive when classmates are on the app — let students bring them in */
  async invite(room) {
    const r = this._rooms.find(x => x.room === room);
    const where = r ? `the ${r.title} group chat` : 'our faculty and class group chats';
    const url = location.origin + location.pathname.replace(/[^/]*$/, '');
    const text = `Join ${where} on OOU Study Pro. Log in with your access code and open Chats: ${url}`;
    try { if (navigator.share) { await navigator.share({ title: 'OOU Study Pro chats', text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  },
  _starters(kind) {
    return kind === 'faculty'
      ? ['Hello everyone', 'Any update on exams?', 'Who has the timetable?']
      : ['Hello class', 'Who has the course outline?', 'When is our next test?', 'Anyone forming a study group?'];
  },
  async updateBadge() {
    const dot = document.getElementById('chat-unread'); if (!dot) return;
    const seen = this._seen();
    dot.hidden = !this._rooms.some(r => r.last && r.last.id > (seen[r.room] || 0));
  },
  startBackground() {
    clearInterval(this._listPoll);
    const tick = () => { if (!document.hidden && this._code() && Router.current !== 's-chat') this.loadRooms(); };
    setTimeout(tick, 4000);
    this._listPoll = setInterval(tick, 90000);
  },

  /* ── inside a room ── */
  async openRoom(room) {
    this._room = room; this._sig = ''; this._csig = ''; this._data = null;
    const r = this._rooms.find(x => x.room === room) || {};
    document.getElementById('gc-list').hidden = true;
    document.getElementById('gc-room').hidden = false;
    document.getElementById('gc-nav').hidden = true;
    document.getElementById('gc-back').hidden = false;
    document.getElementById('gc-info').hidden = false;
    document.getElementById('gc-seal').textContent = r.kind === 'class' ? String(room).split(':')[1] || '' : this._initials(r.title || '');
    document.body.classList.add('gc-in-room');
    document.getElementById('gc-title').textContent = r.title || 'Room';
    document.getElementById('gc-sub').textContent = `${r.members || 0} ${r.members === 1 ? 'member' : 'members'} · ${r.kind === 'faculty' ? 'all departments' : 'your level only'}`;
    document.getElementById('gc-input').placeholder = r.kind === 'faculty' ? 'Message the faculty…' : 'Message your class…';
    document.getElementById('gc-msgs').innerHTML = '<div class="gc-empty">Loading messages…</div>';
    document.getElementById('s-chat').classList.add('in-room');
    await this.refresh(true);
    clearInterval(this._poll);
    this._poll = setInterval(() => { if (!document.hidden && Router.current === 's-chat' && this._room) this.refresh(); }, 4000);
  },
  closeRoom() {
    clearInterval(this._poll); this._poll = null; this._room = null; this._data = null; this.closeSheet();
    document.getElementById('s-chat').classList.remove('in-room');
    document.body.classList.remove('gc-in-room');
    document.getElementById('gc-list').hidden = false;
    document.getElementById('gc-room').hidden = true;
    document.getElementById('gc-nav').hidden = false;
    document.getElementById('gc-back').hidden = true;
    document.getElementById('gc-info').hidden = true;
    document.getElementById('gc-seal').textContent = 'OOU';
    document.getElementById('gc-title').innerHTML = 'Group <em>Chats</em>';
    document.getElementById('gc-sub').textContent = 'Your faculty and your class';
    this.loadRooms();
  },
  async refresh(first) {
    const code = this._code(), room = this._room; if (!code || !room) return;
    const r = await this._rpc('chat_fetch', { p_code: code, p_room: room });
    if (room !== this._room) return;
    if (r.error) { if (first) document.getElementById('gc-msgs').innerHTML = `<div class="gc-empty">${this._esc(this._errText(r.error))}</div>`; return; }
    this._data = r.data;
    const sig = JSON.stringify([r.data.messages.map(m => [m.id, m.removed, m.alias]), r.data.pin && r.data.pin.id, r.data.muted]);
    const csig = JSON.stringify([r.data.claims, r.data.reps, r.data.myRole]);
    if (csig !== this._csig) { this._csig = csig; this.renderClaims(); }
    if (sig !== this._sig) { this._sig = sig; this.renderRoom(first); }
    if (!this._wait || first) this.setWait(r.data.slowWait || 0);
  },
  renderRoom(first) {
    const d = this._data, box = document.getElementById('gc-msgs');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    const pin = document.getElementById('gc-pin');
    if (d.pin) {
      pin.hidden = false;
      pin.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17v5"/><path d="M9 3h6l-1 6 4 4H6l4-4z"/></svg><div><b>Pinned${d.pin.role === 'admin' ? ' by admin' : d.pin.role === 'rep' ? ' · Class Rep' : d.pin.role === 'asst' ? ' · Asst. Rep' : ''}</b><span>${this._esc(d.pin.body)}</span></div>`;
    } else pin.hidden = true;
    const faculty = d.kind === 'faculty';
    let lastDay = '';
    const html = d.messages.map(m => {
      const day = new Date(m.at).toDateString();
      const sep = day !== lastDay ? `<div class="gc-day">${this._dayLabel(m.at)}</div>` : ''; lastDay = day;
      if (m.removed) return sep + `<div class="gc-m removed ${m.mine ? 'me' : ''}" data-id="${m.id}"><div class="gc-bub"><i>Message removed</i></div></div>`;
      const who = m.mine ? '' : `<div class="gc-who"><b>${this._esc(m.name)}</b>${m.alias ? `<span class="gc-alias">~ ${this._esc(m.alias)}</span>` : ''}${this._roleTag(m.role)}${faculty && m.dept ? `<span class="gc-lv">${this._esc(m.dept)} ${this._esc(m.level || '')}</span>` : ''}</div>`;
      return sep + `<div class="gc-m ${m.mine ? 'me' : ''} ${m.role === 'admin' ? 'adm' : ''}" data-id="${m.id}">${who}<div class="gc-bub">${this._linkify(m.body)}<time>${new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })}</time></div></div>`;
    }).join('');
    if (!html) {
      const alone = (d.members || 0) <= 1;
      box.innerHTML = `<div class="gc-start"><b>Start the conversation</b>
        <p>Type below and press the send arrow, or tap one of these to get it going:</p>
        <div class="gc-chips">${this._starters(d.kind).map(t => `<button type="button" data-start="${this._esc(t)}">${this._esc(t)}</button>`).join('')}</div>
        ${alone ? `<p class="gc-alone">You are the only one from this room on the app so far. Invite classmates so someone can reply.</p>` : ''}
        <button type="button" class="gc-invite" data-invite="${this._esc(this._room)}">Invite classmates</button></div>`;
      box.querySelectorAll('[data-start]').forEach(b => b.addEventListener('click', () => { const i = document.getElementById('gc-input'); i.value = b.dataset.start; i.dispatchEvent(new Event('input')); i.focus(); }));
      box.querySelectorAll('[data-invite]').forEach(b => b.addEventListener('click', () => this.invite(b.dataset.invite)));
    } else box.innerHTML = html;
    if (first || nearBottom) box.scrollTop = box.scrollHeight;
    const lastId = d.messages.length ? d.messages[d.messages.length - 1].id : 0;
    this._markSeen(this._room, lastId);
    const comp = document.getElementById('gc-compose');
    comp.classList.toggle('muted', !!d.muted);
    if (d.muted) this._showSlow(`You are muted${d.mutedUntil ? ' until ' + new Date(d.mutedUntil).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ' by the admin'}. You can still read messages.`);
  },
  _dayLabel(at) { const d = new Date(at), n = new Date(); if (d.toDateString() === n.toDateString()) return 'Today'; const y = new Date(n); y.setDate(n.getDate() - 1); if (d.toDateString() === y.toDateString()) return 'Yesterday'; return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }); },
  _linkify(t) { return this._esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow">$1</a>').replace(/\n/g, '<br>'); },
  _showSlow(txt) { const s = document.getElementById('gc-slow'); s.hidden = !txt; s.innerHTML = txt ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>${this._esc(txt)}` : ''; },
  setWait(sec) {
    clearInterval(this._waitT); this._wait = sec;
    const send = document.getElementById('gc-send');
    const draw = () => {
      if (this._data && this._data.muted) { send.disabled = true; return; }
      if (this._wait > 0) { this._showSlow(`Slow mode · you can send again in 0:${String(this._wait).padStart(2, '0')}`); send.disabled = true; }
      else { this._showSlow(''); send.disabled = false; clearInterval(this._waitT); }
    };
    draw();
    if (sec > 0) this._waitT = setInterval(() => { this._wait = Math.max(0, this._wait - 1); draw(); }, 1000);
  },
  async send() {
    const inp = document.getElementById('gc-input'), body = inp.value.trim();
    if (!body || this._busy || this._wait > 0 || !this._room) return;
    this._busy = true; document.getElementById('gc-send').disabled = true;
    const r = await this._rpc('chat_send', { p_code: this._code(), p_room: this._room, p_body: body });
    this._busy = false;
    if (r.error) { showToast(this._errText(r.error), 3000); this.setWait(this._wait); return; }
    const d = r.data || {};
    if (!d.ok) {
      if (d.error === 'slow') this.setWait(d.wait || 30);
      else if (d.error === 'muted') { showToast('You are muted in group chats.', 3000); this.refresh(); }
      else showToast('Message not sent. Try again.', 2600);
      if (d.error !== 'slow') this.setWait(0);
      return;
    }
    inp.value = ''; inp.style.height = 'auto';
    this.setWait(d.wait || 0);
    await this.refresh();
    const box = document.getElementById('gc-msgs'); box.scrollTop = box.scrollHeight;
  },

  /* ── sheets ── */
  _sheet(html) {
    const sh = document.getElementById('gc-sheet'), bg = document.getElementById('gc-sheet-bg');
    sh.innerHTML = `<div class="gc-grab"></div>${html}`; sh.hidden = false; bg.hidden = false;
    requestAnimationFrame(() => { sh.classList.add('on'); bg.classList.add('on'); });
  },
  closeSheet() {
    const sh = document.getElementById('gc-sheet'), bg = document.getElementById('gc-sheet-bg'); if (!sh) return;
    sh.classList.remove('on'); bg.classList.remove('on'); setTimeout(() => { sh.hidden = true; bg.hidden = true; }, 200);
  },
  openMsgSheet(id) {
    const d = this._data; if (!d) return; const m = d.messages.find(x => x.id === id); if (!m || m.removed) return;
    const isRep = !!d.myRole, acts = [];
    acts.push(`<button data-a="copy">Copy text</button>`);
    if (isRep) acts.push(`<button data-a="pin">${d.pin && d.pin.id === id ? 'Unpin message' : 'Pin for the class'}</button>`);
    if (m.mine || (isRep && m.role !== 'admin')) acts.push(`<button data-a="del" class="warn">${m.mine ? 'Delete my message' : 'Remove message (Rep)'}</button>`);
    if (!m.mine && m.role !== 'admin') acts.push(`<button data-a="report" class="warn">Report to admin</button>`);
    acts.push(`<button data-a="x">Cancel</button>`);
    this._sheet(`<div class="gc-sh-msg"><b>${this._esc(m.mine ? 'You' : m.name)}</b><span>${this._esc(m.body).slice(0, 160)}</span></div><div class="gc-acts">${acts.join('')}</div>`);
    document.querySelectorAll('#gc-sheet .gc-acts button').forEach(b => b.addEventListener('click', () => this._act(b.dataset.a, m)));
  },
  async _act(a, m) {
    const code = this._code();
    if (a === 'x') return this.closeSheet();
    if (a === 'copy') { try { await navigator.clipboard.writeText(m.body); showToast('Copied', 1600); } catch (e) {} return this.closeSheet(); }
    if (a === 'report') {
      this._sheet(`<h4>Report this message</h4><p class="gc-sh-p">The admin will review it. ${this._esc(m.name)} will not see who reported it.</p>
        <textarea id="gc-rep-why" maxlength="200" rows="3" placeholder="What is wrong? (optional)"></textarea>
        <div class="gc-acts"><button data-a="go" class="warn">Send report</button><button data-a="x">Cancel</button></div>`);
      document.querySelector('#gc-sheet [data-a="x"]').onclick = () => this.closeSheet();
      document.querySelector('#gc-sheet [data-a="go"]').onclick = async () => {
        const r = await this._rpc('chat_report', { p_code: code, p_msg: m.id, p_reason: document.getElementById('gc-rep-why').value });
        this.closeSheet(); showToast(r.data && r.data.ok ? 'Report sent to the admin' : 'Could not send the report', 2600);
      };
      return;
    }
    if (a === 'del') { const r = await this._rpc('chat_delete', { p_code: code, p_msg: m.id }); showToast(r.data && r.data.ok ? 'Message removed' : 'Could not remove it', 2200); }
    if (a === 'pin') {
      const un = this._data.pin && this._data.pin.id === m.id;
      const r = await this._rpc('chat_pin', { p_code: code, p_room: this._room, p_msg: un ? null : m.id });
      showToast(r.data && r.data.ok ? (un ? 'Unpinned' : 'Pinned for the class') : 'Could not pin it', 2200);
    }
    this.closeSheet(); this.refresh();
  },
  openTagSheet() {
    const d = this._data; if (!d) return;
    const me = this._me || {}, reps = d.reps || {};
    this._sheet(`<h4>${this._esc(d.title)}</h4>
      <p class="gc-sh-p">${d.kind === 'faculty' ? 'Faculty room for every department and level in your faculty.' : 'Class room for your department and level only.'} Messages are kept for 4 months. Slow mode is 30 seconds.</p>
      ${d.kind === 'class' ? `<div class="gc-reps"><div><small>Class Rep</small><b>${this._esc(reps.rep || 'Not chosen yet')}</b></div><div><small>Assistant Rep</small><b>${this._esc(reps.asst || 'Not chosen yet')}</b></div></div>
      ${this._canClaim() ? `<p class="gc-sh-p">Are you the real representative of this class? Ask for the seat. ${this._need()} classmates must confirm it here, then the admin approves.</p>
      <div class="gc-acts"><button data-a="claim-rep">I am the Class Rep</button><button data-a="claim-asst">I am the Asst. Rep</button></div>` : ''}` : ''}
      <div class="gc-field"><small>Real name (from your code)</small><div>${this._esc(me.name || 'Student')}</div></div>
      <label class="gc-field on"><small>Group tag (optional)</small><input id="gc-alias" maxlength="24" value="${this._esc(d.alias || '')}" placeholder="e.g. Tolu"></label>
      <p class="gc-sh-p">Like WhatsApp: your tag shows next to your real name, as <b>${this._esc(me.name || 'Student')} ~ ${this._esc(d.alias || 'Tolu')}</b>. Your real name never disappears.</p>
      <div class="gc-acts"><button data-a="save" class="pri">Save group tag</button>${d.alias ? '<button data-a="rm">Remove tag</button>' : ''}<button data-a="x">Close</button></div>`);
    const q = s => document.querySelector('#gc-sheet ' + s);
    q('[data-a="x"]').onclick = () => this.closeSheet();
    const save = async v => {
      const r = await this._rpc('chat_set_alias', { p_code: this._code(), p_room: this._room, p_alias: v });
      if (r.data && r.data.ok) { showToast(v ? 'Group tag saved' : 'Group tag removed', 2000); this.closeSheet(); this._sig = ''; this.refresh(); }
      else showToast('Could not save the tag', 2400);
    };
    q('[data-a="save"]').onclick = () => save(document.getElementById('gc-alias').value.trim());
    if (q('[data-a="rm"]')) q('[data-a="rm"]').onclick = () => save('');
    ['rep', 'asst'].forEach(role => { const b = q(`[data-a="claim-${role}"]`); if (b) b.onclick = () => this.openClaimSheet(role); });
  },

  /* ── class rep claims: nominate yourself, classmates confirm, the admin approves ── */
  _need() { const n = (this._data && this._data.members) || 0; return Math.min(10, Math.max(5, Math.ceil(n * 0.2))); },
  _canClaim() { const d = this._data; return !!d && d.kind === 'class' && !(d.claims || []).some(c => c.mine) && d.myRole !== 'rep'; },
  openClaimSheet(role) {
    const label = role === 'rep' ? 'Class Rep' : 'Assistant Rep';
    this._sheet(`<h4>Ask to be ${label}</h4>
      <p class="gc-sh-p">Your classmates will see your request in this chat. When ${this._need()} of them confirm that you are the real ${label}, the admin checks and approves it. Only then does the ${label} label show next to your name.</p>
      <label class="gc-field on"><small>Short note to your class (optional)</small><input id="gc-claim-note" maxlength="140" placeholder="e.g. Elected in our first class meeting"></label>
      <div class="gc-acts"><button data-a="go" class="pri">Send request</button><button data-a="x">Cancel</button></div>`);
    const q = s => document.querySelector('#gc-sheet ' + s);
    q('[data-a="x"]').onclick = () => this.closeSheet();
    q('[data-a="go"]').onclick = async () => {
      const r = await this._rpc('chat_rep_claim', { p_code: this._code(), p_room: this._room, p_role: role, p_note: document.getElementById('gc-claim-note').value.trim() });
      const d = r.data || {};
      if (d.ok) { showToast('Request sent. Your classmates can now confirm it.', 2600); this.closeSheet(); this.refresh(); }
      else showToast(d.error === 'open_claim' ? 'You already have a request open in this class.' : d.error === 'already' ? `You are already the ${label}.` : 'Could not send the request.', 2800);
    };
  },
  renderClaims() {
    const el = document.getElementById('gc-claims'), d = this._data; if (!el) return;
    const list = (d && d.kind === 'class' && d.claims) || [];
    if (!list.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = list.map(c => {
      const seat = c.role === 'rep' ? 'Class Rep' : 'Asst. Rep', pct = Math.min(100, Math.round(c.votes / c.need * 100));
      const state = c.status === 'ready' ? 'Confirmed by the class · waiting for the admin' : `${c.votes} of ${c.need} classmates confirmed`;
      let act = '';
      if (c.mine) act = `<button type="button" data-cw="${c.id}">Withdraw</button>`;
      else if (c.iVoted) act = `<button type="button" class="done" data-cu="${c.id}">Confirmed · undo</button>`;
      else if (c.iVotedOther) act = `<span class="gc-cl-x">You confirmed someone else</span>`;
      else act = `<button type="button" class="pri" data-cv="${c.id}">Confirm</button>`;
      return `<div class="gc-cl"><div class="gc-cl-t"><b>${c.mine ? 'You' : this._esc(c.name)}</b> ${c.mine ? 'asked' : 'says they are'} to be your <span class="gc-role ${c.role}">${seat}</span>${c.note ? `<i>"${this._esc(c.note)}"</i>` : ''}</div>
        <div class="gc-cl-m"><i style="width:${pct}%"></i></div>
        <div class="gc-cl-f"><span>${state}</span>${act}</div></div>`;
    }).join('') + (d.members < 6 ? `<div class="gc-cl-n">Your class has ${d.members} member${d.members === 1 ? '' : 's'} on the app so far. At least 5 classmates must confirm.</div>` : '');
    const call = async (fn, id, ok) => {
      const r = await this._rpc(fn, { p_code: this._code(), p_claim: Number(id) });
      const x = r.data || {};
      if (x.ok) { if (ok) showToast(ok, 2200); this.refresh(); }
      else showToast(x.error === 'voted_other' ? 'You already confirmed someone else for this seat. Undo that first.' : 'Could not update. Try again.', 2800);
    };
    el.querySelectorAll('[data-cv]').forEach(b => b.onclick = () => { if (confirm('Confirm that this classmate is your real representative?')) call('chat_rep_vote', b.dataset.cv, 'Thanks. Your confirmation counts.'); });
    el.querySelectorAll('[data-cu]').forEach(b => b.onclick = () => call('chat_rep_unvote', b.dataset.cu, 'Confirmation removed'));
    el.querySelectorAll('[data-cw]').forEach(b => b.onclick = () => { if (confirm('Withdraw your request?')) call('chat_rep_withdraw', b.dataset.cw, 'Request withdrawn'); });
  },

  reset() { clearInterval(this._poll); clearInterval(this._listPoll); this._room = null; this._rooms = []; this._data = null; },
};

/* ════════════════════════════════════════════════════════════════════════
   ContinueCard — "Continue where you stopped" on the dashboard.
   Remembers the last course and tab the student opened on this device.
   ════════════════════════════════════════════════════════════════════════ */
const ContinueCard = {
  KEY: 'oou_last_study_v1',
  save(code, name, tab) {
    try {
      const u = typeof App!=="undefined" && App.state.user; if (!u || !code) return;
      const prev = this.get() || {};
      localStorage.setItem(this.KEY, JSON.stringify({ who: u.code, code, name: name || (prev.code === code ? prev.name : code), tab: tab || 'notes', at: Date.now() }));
    } catch (e) {}
  },
  get() { try { return JSON.parse(localStorage.getItem(this.KEY) || 'null'); } catch (e) { return null; } },
  render() {
    const card = document.getElementById('cont-card'); if (!card) return;
    const u = typeof App!=="undefined" && App.state.user, last = this.get();
    const live = (typeof Catalog!=="undefined" && Catalog.getLiveCourses && Catalog.getLiveCourses()) || [];
    const crs = last && u && last.who === u.code && live.find(c => c.code === last.code);
    if (!crs) { card.classList.remove('on'); return; }
    const tabName = { notes: 'Notes', textbook: 'Textbook', quiz: 'Quiz' }[last.tab] || 'Notes';
    let pct = 0;
    try { pct = Number(Store.getBestScore(u.code, crs.code)) || 0; } catch (e) {}
    pct = Math.max(0, Math.min(100, Math.round(pct)));
    document.getElementById('cont-ring').style.setProperty('--p', pct);
    document.getElementById('cont-pct').textContent = pct + '%';
    document.getElementById('cont-title').textContent = `${crs.code} · ${crs.name || ''}`;
    const ago = Math.round((Date.now() - last.at) / 60000);
    document.getElementById('cont-sub').textContent = `${tabName} · ${ago < 1 ? 'just now' : ago < 60 ? ago + ' min ago' : ago < 1440 ? Math.round(ago / 60) + ' h ago' : Math.round(ago / 1440) + ' d ago'}${pct ? ' · best quiz ' + pct + '%' : ''}`;
    card.classList.add('on');
    card.onclick = async () => { await CourseScreen.open(crs.code); if (last.tab && last.tab !== 'notes') CourseScreen.showTab(last.tab); };
  },
};
