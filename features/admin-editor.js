/* ═══════════════════════════════════════════════════════
   LAZY MODULE — Content editor (CodeMirror JSON editor + AI Content Generator).
   Loaded the first time the Editor tab / AI generator is opened; not part of the first download.
═══════════════════════════════════════════════════════ */

/* v2.9.5: the admin AI Draft feature (AIContentGen) was removed completely — no Gemini keys or AI calls exist on the admin side. */

/* Change these two lines if your final website address or WhatsApp number changes — every template uses them. */
const SITE_URL = 'https://precious-examprep.netlify.app';
const ADMIN_WA = '2349016898444';

/* ═══════════════════════════════════════════════════
   VS CODE JSON EDITOR
═══════════════════════════════════════════════════ */
const VscEditor = {
  /* ── Engine ─────────────────────────────────────────────────────────
     The editor is CodeMirror 6 (vendor/cm6-json.min.js, self-hosted, loaded
     only when this tab opens). It draws a REAL caret and real text — no
     transparent textarea over a painted copy — which removes the cursor
     drift. If the file can't be loaded (first visit offline), a plain
     textarea takes over so content can still be edited and saved. */
  _cm: null, _ta: null, _pending: '', _loading: false, _bound: false,
  _probs: [], _valid: false,
  _SRC: 'vendor/cm6-json.min.js?v=2.9.1',
  _PLACEHOLDER: '// Load a course or paste JSON here\n{\n  "metadata": {},\n  "notes": [],\n  "textbook": [],\n  "qbank": []\n}',

  init() {
    const host = document.getElementById('vsc-cm');
    if (!host) return;
    this._bindUi();
    if (this._cm || this._ta || this._loading) return;
    if (window.OOUCM) { this._mount(host); return; }
    this._loading = true;
    host.innerHTML = '<div class="vsc-loading">⏳ Loading editor…</div>';
    const s = document.createElement('script');
    s.src = this._SRC;
    s.onload  = () => { this._loading = false; host.innerHTML = ''; this._mount(host); };
    s.onerror = () => { this._loading = false; host.innerHTML = ''; this._mountFallback(host); };
    document.head.appendChild(s);
  },

  _mount(host) {
    this._cm = window.OOUCM.createEditor(host, {
      doc: this._pending, placeholder: this._PLACEHOLDER,
      onUpdate: () => this._counts(),
      lint: text => this._lintPass(text),
    });
    this._pending = '';
    this._counts(); this._analyze(this._cm.getValue());
  },
  _mountFallback(host) {
    const ta = document.createElement('textarea');
    ta.id = 'vsc-textarea'; ta.className = 'vsc-fallback'; ta.value = this._pending; this._pending = '';
    ta.placeholder = this._PLACEHOLDER;
    ta.setAttribute('spellcheck', 'false'); ta.setAttribute('autocapitalize', 'off'); ta.setAttribute('autocorrect', 'off');
    ta.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      e.preventDefault(); const s = ta.selectionStart;
      ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(ta.selectionEnd); ta.selectionStart = ta.selectionEnd = s + 2; this._soon();
    });
    ta.addEventListener('input', () => this._soon());
    host.appendChild(ta); this._ta = ta;
    document.querySelectorAll('.vsc-tool').forEach(b => { b.style.display = 'none'; });
    this._counts(); this._analyze(ta.value);
    if (typeof toast === 'function') toast('⚠ Advanced editor could not load — using the basic editor. Saving still works.', 4500);
  },
  _soon() { clearTimeout(this._t); this._t = setTimeout(() => { this._counts(); this._analyze(this.getValue()); }, 200); },

  _bindUi() {
    if (this._bound) return; this._bound = true;
    const q = id => document.getElementById(id);
    q('vsc-prob-btn')?.addEventListener('click', () => this._togglePop());
    q('vsc-prob-close')?.addEventListener('click', () => this._closePop());
    q('vsc-prob-fix')?.addEventListener('click', () => { this._closePop(); this.format(); });
    q('vsc-undo')?.addEventListener('click', () => this._cm && this._cm.undo());
    q('vsc-redo')?.addEventListener('click', () => this._cm && this._cm.redo());
    q('vsc-find')?.addEventListener('click', () => this._cm && this._cm.find());
    q('vsc-prob-list')?.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) this.goTo(+b.dataset.i); });
    document.addEventListener('click', e => { const p = q('vsc-prob-pop'); if (p && p.style.display === 'block' && !e.target.closest('#vsc-prob-pop, #vsc-prob-btn')) this._closePop(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') this._closePop(); });
  },

  /* ── Status bar, ⚠ button and problem list ─────────────────────────── */
  _counts() {
    const st = this._cm ? this._cm.stats() : { chars: (this._ta ? this._ta.value.length : 0), lines: (this._ta ? this._ta.value.split('\n').length : 1) };
    const c = document.getElementById('vsc-char-count'), l = document.getElementById('vsc-line-count');
    if (c) c.textContent = `${st.chars.toLocaleString()} chars`;
    if (l) l.textContent = `${st.lines} line${st.lines === 1 ? '' : 's'}`;
  },
  _lintPass(text) {            /* called by the editor a moment after typing stops */
    this._analyze(text);
    return this._probs.map(p => ({ line: p.line, col: p.col, len: p.len || 1, message: p.msg }));
  },
  _analyze(text) {
    const statEl = document.getElementById('vsc-json-status');
    let probs = [], valid = false;
    const empty = !String(text || '').trim();
    if (!empty) {
      try { JSON.parse(text); valid = true; }
      catch (e) {
        probs = this._diagnose(text);
        const pm = /position (\d+)/.exec(e.message || '');
        if (pm) { const p = this._lc(text, +pm[1]); if (!probs.some(x => x.line === p.line)) probs.push({ line: p.line, col: p.col, len: 1, msg: 'JSON stops making sense here: ' + e.message }); }
        if (!probs.length) probs.push({ line: 1, col: 1, len: 1, msg: String(e.message || 'Invalid JSON') });
        probs.sort((a, b) => a.line - b.line || a.col - b.col);
      }
    }
    this._valid = valid; this._probs = probs;
    if (statEl) {
      if (empty) { statEl.textContent = '—'; statEl.style.color = 'rgba(255,255,255,0.6)'; }
      else if (valid) { statEl.textContent = '✓ Valid JSON'; statEl.style.color = '#4EC9B0'; }
      else { statEl.textContent = `✗ ${probs.length} problem${probs.length === 1 ? '' : 's'}`; statEl.style.color = '#FF8A8A'; }
    }
    const btn = document.getElementById('vsc-prob-btn');
    if (btn) { btn.style.display = probs.length ? 'flex' : 'none'; btn.querySelector('b').textContent = probs.length > 99 ? '99+' : probs.length; }
    const pop = document.getElementById('vsc-prob-pop');
    if (pop && pop.style.display === 'block') { if (probs.length) this._renderPop(); else this._closePop(); }
  },
  _renderPop() {
    const list = document.getElementById('vsc-prob-list'), head = document.getElementById('vsc-prob-title'); if (!list) return;
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const p = this._probs;
    if (head) head.textContent = `⚠ ${p.length} problem${p.length === 1 ? '' : 's'} — tap one to jump to it`;
    list.innerHTML = p.slice(0, 100).map((x, i) => `<button type="button" class="vsc-err-item" data-i="${i}"><span>Line ${x.line}, col ${x.col}</span> ${esc(x.msg)}</button>`).join('') + (p.length > 100 ? `<div class="vsc-err-more">…and ${p.length - 100} more</div>` : '');
  },
  _togglePop() { const pop = document.getElementById('vsc-prob-pop'); if (!pop) return; if (pop.style.display === 'block') this._closePop(); else this._openPop(); },
  _openPop() { const pop = document.getElementById('vsc-prob-pop'); if (!pop || !this._probs.length) return; this._renderPop(); pop.style.display = 'block'; },
  _closePop() { const pop = document.getElementById('vsc-prob-pop'); if (pop) pop.style.display = 'none'; },
  _lc(src, pos) { const pre = src.slice(0, pos); const ls = pre.split('\n'); return { line: ls.length, col: ls[ls.length - 1].length + 1 }; },
  goTo(i) {
    const p = (this._probs || [])[i]; if (!p) return;
    this._closePop();
    if (this._cm) { this._cm.goTo(p.line, p.col, p.len || 1); return; }
    const ta = this._ta; if (!ta) return;
    const lines = ta.value.split('\n'); let off = 0; for (let k = 0; k < p.line - 1; k++) off += lines[k].length + 1;
    off += Math.max(0, p.col - 1); ta.focus(); ta.setSelectionRange(off, Math.min(ta.value.length, off + (p.len || 1)));
    ta.scrollTop = Math.max(0, (p.line - 4) * 20);
  },

  /* Walks the text once and reports EVERY structural problem, including where an unclosed bracket or string was OPENED
     (the browser's own message only says where it finally gave up). */
  _diagnose(src) {
    const out = [], stack = []; let line = 1, col = 0, prev = 'none', prevPos = null;
    const n = src.length; let i = 0;
    const add = (l, c, msg, len) => out.push({ line: l, col: c, len: len || 1, msg });
    const startsValue = ch => /["\-0-9a-zA-Z{\[]/.test(ch);
    while (i < n) {
      const ch = src[i];
      if (ch === '\n') { line++; col = 0; i++; continue; }
      col++;
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '"') {
        if (prev === 'value' && prevPos) add(prevPos.line, prevPos.col, 'Missing comma after this value', prevPos.len);
        const sl = line, sc = col; let j = i + 1, closed = false;
        while (j < n) { const c = src[j]; if (c === '\\') { j += 2; continue; } if (c === '\n') break; if (c === '"') { closed = true; break; } j++; }
        if (!closed) { add(sl, sc, 'Unterminated string — the quote opened here is never closed', j - i); i = j; prev = 'comma'; prevPos = { line: sl, col: sc }; continue; }
        const slen = j - i + 1; col += j - i; i = j + 1; prev = 'value'; prevPos = { line: sl, col: sc, len: slen }; continue;
      }
      if (ch === "'") { add(line, col, "Single quotes are not allowed — use double quotes"); i++; continue; }
      if (ch === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { add(line, col, 'Comments are not allowed in JSON'); while (i < n && src[i] !== '\n') i++; continue; }
      if (ch === '{' || ch === '[') {
        if (prev === 'value' && prevPos) add(prevPos.line, prevPos.col, 'Missing comma before the next item', prevPos.len);
        stack.push({ ch, line, col }); prev = 'open'; prevPos = { line, col }; i++; continue;
      }
      if (ch === '}' || ch === ']') {
        if (prev === 'comma' && prevPos) add(prevPos.line, prevPos.col, 'Trailing comma — remove it before the closing bracket', prevPos.len);
        const top = stack.pop();
        if (!top) add(line, col, `Unexpected "${ch}" — nothing is open here`);
        else if ((top.ch === '{') !== (ch === '}')) { add(line, col, `Expected "${top.ch === '{' ? '}' : ']'}" but found "${ch}"`); add(top.line, top.col, `"${top.ch}" opened here was closed with the wrong bracket`); }
        prev = 'value'; prevPos = { line, col }; i++; continue;
      }
      if (ch === ',') { if (prev === 'comma' || prev === 'open') add(line, col, 'Unexpected comma'); prev = 'comma'; prevPos = { line, col }; i++; continue; }
      if (ch === ':') { prev = 'colon'; prevPos = { line, col }; i++; continue; }
      if (startsValue(ch)) {
        if (prev === 'value' && prevPos) add(prevPos.line, prevPos.col, 'Missing comma after this value', prevPos.len);
        const sl = line, sc = col; let j = i; while (j < n && /[^\s,\]}:]/.test(src[j])) j++;
        const tok = src.slice(i, j);
        if (!/^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)$/.test(tok)) add(sl, sc, `"${tok.slice(0, 20)}" is not a valid value (text must be in double quotes)`, tok.length);
        col += j - i - 1; i = j; prev = 'value'; prevPos = { line: sl, col: sc, len: tok.length }; continue;
      }
      add(line, col, `Unexpected character "${ch}"`); i++;
    }
    stack.forEach(o => add(o.line, o.col, `"${o.ch}" opened here is never closed`));
    return out;
  },


  /* ── Auto-repair for the Format JSON button ──────────────────────────
     A forgiving parser: it reads what the admin MEANT and rebuilds clean JSON.
     Fixes: unclosed/mismatched brackets, missing or trailing commas, unterminated
     strings, single/smart quotes, unquoted keys, comments, True/False/None.
     It never runs on valid JSON, and the result replaces the text as ONE undo step. */
  repair(src) {
    src = String(src || '').replace(/^\uFEFF/, '');
    const n = src.length; let i = 0, depth = 0; const fixes = [];
    const fix = m => { fixes.push(m); };
    const isOpenQuote = c => c === '"' || c === "'" || c === '\u201C' || c === '\u2018';
    const ws = () => {
      for (;;) {
        while (i < n && /\s/.test(src[i])) i++;
        if (src[i] === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; fix('removed a comment'); continue; }
        if (src[i] === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; fix('removed a comment'); continue; }
        break;
      }
    };
    const str = () => {
      const open = src[i], smart = open === '\u201C' || open === '\u2018';
      if (open !== '"') fix(open === "'" ? 'changed single quotes to double quotes' : 'changed curly quotes to straight quotes');
      i++; let out = '', closed = false;
      while (i < n) {
        const c = src[i];
        if (c === '\\') {
          const d = src[i + 1];
          if (d === undefined) { i++; break; }
          if (d === 'u' && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) { out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)); i += 6; continue; }
          const map = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '"': '"', '\\': '\\', '/': '/', "'": "'" };
          if (d in map) { out += map[d]; i += 2; continue; }
          out += '\\' + d; i += 2; fix('escaped a stray backslash'); continue;
        }
        if (c === open || (smart && (c === '\u201D' || c === '\u2019' || c === '"')) || (open === "'" && c === "'")) { i++; closed = true; break; }
        if (c === '\n') {
          /* A newline inside a string: either the closing quote was forgotten, or this is real multi-line text. */
          let k = i + 1; while (k < n && /[ \t\r]/.test(src[k])) k++;
          const rest = src.slice(k, k + 200);
          const looksStructural = k >= n || /^[}\],]/.test(rest) || /^["']?[^"'\n]*["']?\s*:/.test(rest) && /^["']/.test(rest) || /^\n/.test(rest);
          if (looksStructural) break;
          out += '\n'; i++; fix('turned a line break inside text into \\n'); continue;
        }
        out += c; i++;
      }
      if (!closed) fix('closed a string that was missing its end quote');
      return out;
    };
    const bare = () => {
      /* first a plain token (stops at whitespace) — enough for numbers and true/false/null */
      let j = i; while (j < n && !/[\s,}\]]/.test(src[j])) j++;
      let tok = src.slice(i, j);
      if (tok === '') { let k = i; while (k < n && /[ \t\r]/.test(src[k])) k++; if (k >= n || /[\n,}\]]/.test(src[k])) { i = k; return { missing: true }; } }
      const lit = { true: true, false: false, null: null, True: true, False: false, None: null, undefined: null, NaN: null, Infinity: null };
      if (Object.prototype.hasOwnProperty.call(lit, tok)) { i = j; if (!['true', 'false', 'null'].includes(tok)) fix(`changed ${tok} to valid JSON`); return { v: lit[tok] }; }
      if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(tok)) { const num = Number(tok); if (isFinite(num)) { i = j; if (!/^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/.test(tok)) fix('normalised a number'); return { v: num }; } }
      /* otherwise it is unquoted text — read to the end of the item */
      j = i; while (j < n && !/[,}\]\n]/.test(src[j])) j++;
      tok = src.slice(i, j).trim(); i = j;
      tok = tok.replace(/^["'\u201C\u2018]/, '').replace(/["'\u201D\u2019]$/, '');
      fix('put unquoted text in quotes'); return { v: tok };
    };
    const value = () => {
      ws(); if (++depth > 300) throw new Error('too deep');
      let r; const c = src[i];
      if (c === '{') r = obj(); else if (c === '[') r = arr(); else if (isOpenQuote(c)) r = { v: str() }; else r = bare();
      depth--; return r;
    };
    const obj = () => {
      i++; const o = {};
      for (;;) {
        ws();
        if (i >= n) { fix('added a missing }'); return { v: o }; }
        const c = src[i];
        if (c === '}') { i++; return { v: o }; }
        if (c === ']') { fix('closed a { that was missing its }'); return { v: o }; }
        if (c === ',') { i++; fix('removed an extra comma'); continue; }
        let key;
        if (isOpenQuote(c)) key = str();
        else {
          let j = i; while (j < n && !/[:,}\]\n]/.test(src[j])) j++;
          key = src.slice(i, j).trim().replace(/^["']|["']$/g, ''); const adv = j > i; i = j;
          if (!adv) { i++; fix('skipped a stray character'); continue; }
          if (key === '') { continue; }
          fix('put an unquoted key in quotes');
        }
        ws();
        if (src[i] === ':') i++; else fix('added a missing colon');
        ws();
        let v;
        if (i >= n || /[,}\]]/.test(src[i])) { v = null; fix('filled an empty value with null'); }
        else { const r = value(); if (r.missing) { v = null; fix('filled an empty value with null'); } else v = r.v; }
        o[key] = v;
        ws();
        if (src[i] === ',') { i++; ws(); if (src[i] === '}') fix('removed a trailing comma'); continue; }
        if (src[i] === '}') { i++; return { v: o }; }
        if (src[i] === ']' || i >= n) continue;
        fix('added a missing comma');
      }
    };
    const arr = () => {
      i++; const a = [];
      for (;;) {
        ws();
        if (i >= n) { fix('added a missing ]'); return { v: a }; }
        const c = src[i];
        if (c === ']') { i++; return { v: a }; }
        if (c === '}') { fix('closed a [ that was missing its ]'); return { v: a }; }
        if (c === ',') { i++; fix('removed an extra comma'); continue; }
        const before = i; const r = value();
        if (!r.missing) a.push(r.v); else if (i === before) { i++; fix('skipped a stray character'); }
        ws();
        if (src[i] === ',') { i++; ws(); if (src[i] === ']') fix('removed a trailing comma'); continue; }
        if (src[i] === ']') { i++; return { v: a }; }
        if (src[i] === '}' || i >= n) continue;
        fix('added a missing comma');
      }
    };
    try {
      ws();
      if (src[i] !== '{' && src[i] !== '[') return { ok: false, fixes, reason: 'This does not start like JSON ({ or [).' };
      const top = value();
      ws();
      while (i < n && (src[i] === '}' || src[i] === ']')) { i++; fix('removed an extra closing bracket'); ws(); }
      if (i < n) return { ok: false, fixes, reason: 'There is extra text after the JSON ends.' };
      const text = JSON.stringify(top.v, null, 2);
      JSON.parse(text);
      return { ok: true, text, fixes };
    } catch (e) { return { ok: false, fixes, reason: String(e && e.message || e) }; }
  },

  /* ── Public API (unchanged for the rest of the admin panel) ─────────── */
  _replace(text) {
    if (this._cm) this._cm.replaceAll(text);
    else if (this._ta) { this._ta.value = text; this._soon(); }
  },
  setValue(text) {
    text = text || '';
    if (this._cm) { this._cm.setValue(text); this._counts(); this._analyze(text); }
    else if (this._ta) { this._ta.value = text; this._counts(); this._analyze(text); }
    else { this._pending = text; this._analyze(text); }
  },
  getValue() { return this._cm ? this._cm.getValue() : (this._ta ? this._ta.value : this._pending); },
  isValid() { const v = this.getValue(); if (!String(v).trim()) return false; try { JSON.parse(v); return true; } catch (e) { return false; } },

  /* Drops text at the caret (Insert Image puts its {{img:URL}} marker exactly where the admin was). */
  insertAtCursor(text) {
    if (this._cm) { this._cm.insertAtCursor(text); return; }
    const ta = this._ta; if (!ta) { this._pending += text; return; }
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + text + ta.value.slice(e); ta.selectionStart = ta.selectionEnd = s + text.length; ta.focus(); this._soon();
  },

  /* Format JSON also puts a course's keys back in the standard order (metadata first) — see CourseJsonOrder in admin.js */
  _ordered(text) { try { return (typeof CourseJsonOrder !== 'undefined') ? CourseJsonOrder.text(text) : JSON.stringify(JSON.parse(text), null, 2); } catch (e) { return text; } },

  format() {
    const val = this.getValue();
    if (!val.trim()) return;
    try { JSON.parse(val); this._replace(this._ordered(val)); toast('✓ JSON formatted.'); return; } catch (e) { /* not valid yet — try to repair */ }
    const r = this.repair(val);
    if (r.ok) {
      this._replace(this._ordered(r.text));
      const k = r.fixes.length;
      toast(`🔧 Fixed ${k} problem${k === 1 ? '' : 's'} and formatted — look it over (↶ Undo reverts).`, 5000);
    } else {
      toast('⚠ Could not fix everything automatically — tap ⚠ to see what is left.', 5000);
      this._analyze(val); this._openPop();
    }
  },
};

/* ═══════════════════════════════════════════════════
   COURSE CONFIG MIRROR — must stay in sync with app.js
═══════════════════════════════════════════════════ */
/* v2.9.3: COURSES_BASE, _codeLevel and getLiveCourses now live in admin.js (core). They were here before, which made the
   Students panel, Courses tab and others fail until the Content Editor had been opened once. */
