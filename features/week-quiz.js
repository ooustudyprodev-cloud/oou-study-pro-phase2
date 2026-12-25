/* ═══════════════════════════════════════════════════════
   LAZY MODULE — Week quick-check quiz — loaded the first time a student starts one.
   Loaded with the app by a normal <script> tag in index.html.
   Nothing here runs until the file is requested.
═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   WEEK QUIZ — Quick Check after each week's notes
   Filters qbank by question.week field. Max 15 questions.
═══════════════════════════════════════════════════════ */
const WeekQuiz = {
  _pool:[], _answers:[], _current:0, _score:0, _weekNum:0, _submitted:false,

  open(courseCode, weekNum) {
    if (!courseCode) { showToast('Open a course first.', 2000); return; }
    DataLoader.load(courseCode).then(data => {
      const pool = (data.qbank||[]).filter(q =>
        q.week === weekNum || q.week === String(weekNum) || Number(q.week) === weekNum
      );
      if (!pool.length) { showToast(`No Quick Check questions for Week ${weekNum} yet.`, 3000); return; }
      this._pool = _shuffle([...pool]).slice(0, 10);
      this._answers = new Array(this._pool.length).fill(null);
      this._current = 0; this._score = 0; this._weekNum = weekNum; this._submitted = false;
      /* Clear cached shuffle on fresh open */
      this._pool.forEach(item => { delete item._wqIdxMap; delete item._wqAns; });
      this._render();
      const m = document.getElementById('wq-modal');
      if (m) { m.style.display = 'flex'; document.body.style.overflow = 'hidden'; }
    }).catch(() => showToast('Could not load questions.', 2000));
  },

  close() {
    const m = document.getElementById('wq-modal');
    if (m) { m.style.display = 'none'; document.body.style.overflow = ''; }
  },

  _render() {
    const t = document.getElementById('wq-title');
    if (t) t.textContent = `Week ${this._weekNum} Quick Check`;
    /* _showResults() hides these after a finished attempt — restore them
       on every fresh render so a retake doesn't silently leave Submit
       (and the question nav) invisible. */
    const nav = document.getElementById('wq-nav');
    const sub = document.getElementById('wq-submit');
    if (nav) nav.style.display = 'block';
    if (sub) sub.style.display = 'block';
    this._renderQ(); this._renderNav(); this._updateSubBtn();
  },

  _shuffleItem(item) {
    if (item._wqIdxMap) return;
    const idxMap = item.opts.map((_, i) => i);
    for (let i = idxMap.length-1; i > 0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [idxMap[i],idxMap[j]] = [idxMap[j],idxMap[i]];
    }
    item._wqIdxMap = idxMap;
    const rev = {}; idxMap.forEach((orig, newPos) => { rev[orig] = newPos; });
    const origAns = Array.isArray(item.ans) ? item.ans : [item.ans];
    item._wqAns = origAns.map(a => rev[a]).filter(a => a !== undefined);
  },

  _renderQ() {
    const body = document.getElementById('wq-body'); if (!body) return;
    const item = this._pool[this._current];
    this._shuffleItem(item);
    const opts = item._wqIdxMap.map(i => item.opts[i]);
    const prev = this._answers[this._current];
    const prevChosen = prev ? prev.chosen : -1;
    body.innerHTML = `
      <div style="font-size:0.625rem;font-weight:700;color:var(--text-300,rgba(255,255,255,0.45));text-transform:uppercase;letter-spacing:0.8px;margin-bottom:10px">
        Q ${this._current+1} / ${this._pool.length}
        ${item.type==='research'?'<span style="margin-left:8px;padding:2px 7px;border-radius:10px;background:rgba(123,47,190,0.15);color:#B57BFF;font-size:0.625rem">🔬 Broader Scope</span>':''}
      </div>
      <div style="font-size:0.875rem;line-height:1.65;color:var(--text-100,rgba(255,255,255,0.95));margin-bottom:16px">${renderWithImages(item.q||'')}</div>
      <div id="wq-opts">${opts.map((opt,i)=>`
        <button class="q-opt${i===prevChosen?' q-opt-selected':''}" data-i="${i}" type="button" style="width:100%;text-align:left;margin-bottom:7px">
          <span class="opt-letter">${['A','B','C','D'][i]||i}</span><span>${_safe(opt)}</span>
        </button>`).join('')}</div>`;
    document.getElementById('wq-opts')?.querySelectorAll('.q-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this._submitted) return;
        const chosen = +btn.dataset.i;
        this._answers[this._current] = { chosen };
        document.getElementById('wq-opts')?.querySelectorAll('.q-opt').forEach(b => b.classList.remove('q-opt-selected'));
        btn.classList.add('q-opt-selected');
        this._renderNav(); this._updateSubBtn();
        setTimeout(() => {
          const next = this._nextUnanswered(this._current+1);
          if (next !== -1) { this._current = next; this._renderQ(); this._renderNav(); }
        }, 280);
      });
    });
  },

  _nextUnanswered(from) {
    for (let i=from; i<this._pool.length; i++) if (!this._answers[i]) return i;
    for (let i=0; i<from; i++) if (!this._answers[i]) return i;
    return -1;
  },

  _renderNav() {
    const nav = document.getElementById('wq-nav'); if (!nav) return;
    nav.innerHTML = `<div class="qn-grid">` + this._pool.map((_,i) => {
      let cls = 'qn-btn';
      if (i===this._current) cls += ' qn-current';
      else if (this._answers[i]) cls += ' qn-answered';
      return `<button class="${cls}" data-qi="${i}" type="button">${i+1}</button>`;
    }).join('') + `</div>`;
    nav.querySelectorAll('.qn-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (this._submitted) return;
        this._current = +btn.dataset.qi;
        this._renderQ(); this._renderNav();
      });
    });
  },

  _updateSubBtn() {
    const btn = document.getElementById('wq-submit'); if (!btn) return;
    const answered = this._answers.filter(Boolean).length;
    btn.textContent = `Submit (${answered}/${this._pool.length} answered)`;
    btn.disabled = answered===0; btn.style.opacity = answered===0?'0.4':'1';
  },

  submit() {
    if (this._submitted) return;
    const answered = this._answers.filter(Boolean).length;
    if (answered===0) return;
    const unanswered = this._pool.length - answered;
    if (unanswered>0 && !confirm(`${unanswered} unanswered. Submit anyway?`)) return;
    this._submitted = true; this._score = 0;
    this._pool.forEach((item, i) => {
      const ans = this._answers[i];
      if (!ans) { this._answers[i] = {chosen:-1, correct:false}; return; }
      const correct = item._wqAns || (Array.isArray(item.ans)?item.ans:[item.ans]);
      const isRight = correct.includes(ans.chosen);
      this._answers[i] = {...ans, correct:isRight};
      if (isRight) this._score++;
    });
    this._showResults();
  },

  _showResults() {
    const body = document.getElementById('wq-body');
    const nav  = document.getElementById('wq-nav');
    const sub  = document.getElementById('wq-submit');
    if (nav) nav.style.display='none';
    if (sub) sub.style.display='none';
    const pct = Math.round(this._score/this._pool.length*100);
    const g   = _grade(pct);
    if (body) body.innerHTML = `
      <div style="text-align:center;padding:24px 0">
        <div style="font-size:3.625rem;font-family:Sora,sans-serif;font-weight:800;color:${_gradeColor(g)}">${pct}%</div>
        <div style="font-size:1.0625rem;font-weight:700;color:var(--text-100,rgba(255,255,255,0.95));margin:8px 0">${this._score}/${this._pool.length} correct</div>
        <div style="font-size:0.8125rem;color:var(--text-300,rgba(255,255,255,0.45));margin-bottom:20px">${_gradeMsg(g)}</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button onclick="WeekQuiz.toggleReview()" id="wq-review-btn" style="padding:12px 24px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.15);color:var(--text-100,rgba(255,255,255,0.95));border-radius:10px;font-family:Sora,sans-serif;font-weight:700;font-size:0.8125rem;cursor:pointer">👁 Review Answers</button>
          <button onclick="WeekQuiz.close()" style="padding:12px 32px;background:linear-gradient(135deg,var(--gold-500,#FFB703),var(--gold-400,#E9A915));color:var(--navy-900,#040D1A);border:none;border-radius:10px;font-family:Sora,sans-serif;font-weight:800;font-size:0.875rem;cursor:pointer">Done ✓</button>
        </div>
        <div id="wq-review-list" style="display:none;text-align:left;margin-top:18px"></div>
      </div>`;
  },

  /* Post-submission only — this._submitted guarantees toggleReview()
     can never be reached before Submit, since the button that calls it
     is only rendered inside _showResults(). */
  toggleReview() {
    const list = document.getElementById('wq-review-list');
    const btn  = document.getElementById('wq-review-btn');
    if (!list) return;
    if (list.style.display === 'block') { list.style.display = 'none'; if (btn) btn.textContent = '👁 Review Answers'; return; }
    list.innerHTML = this._pool.map((item, i) => {
      const ans = this._answers[i] || { chosen: -1, correct: false };
      const opts = item._wqIdxMap ? item._wqIdxMap.map(idx => item.opts[idx]) : (item.opts || []);
      const correctIdx = (item._wqAns && item._wqAns[0] !== undefined) ? item._wqAns[0] : -1;
      const letters = ['A','B','C','D','E','F'];
      return `<div style="border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:12px;margin-bottom:10px">
        <div style="font-size:0.7812rem;font-weight:700;color:var(--text-100,rgba(255,255,255,0.95));margin-bottom:8px">${ans.correct?'✅':'❌'} Q${i+1}. ${renderWithImages(item.q||'')}</div>
        ${opts.map((o,oi) => {
          const isChosen = oi===ans.chosen, isCorrect = oi===correctIdx;
          let style = 'padding:6px 10px;border-radius:6px;font-size:0.75rem;margin-bottom:4px;';
          if (isCorrect) style += 'background:rgba(0,214,143,0.15);color:#00D68F;';
          else if (isChosen) style += 'background:rgba(240,85,76,0.15);color:#F0554C;';
          else style += 'color:var(--text-300,rgba(255,255,255,0.45));';
          return `<div style="${style}">${letters[oi]||oi+1}. ${_safe(o)}${isCorrect?' ✓ Correct answer':''}${isChosen&&!isCorrect?' (your answer)':''}</div>`;
        }).join('')}
        ${item.why ? `<div style="font-size:0.7188rem;color:var(--text-300,rgba(255,255,255,0.45));margin-top:6px;padding-top:6px;border-top:1px solid rgba(255,255,255,0.08)"><strong>Why:</strong> ${renderWithImages(item.why)}</div>` : ''}
      </div>`;
    }).join('');
    list.style.display = 'block';
    if (btn) btn.textContent = '👁 Hide Review';
  },
};
