/* ═══════════════════════════════════════════════════════
   LAZY MODULE — Scientific calculator — loaded the first time the calculator button is tapped.
   Loaded with the app by a normal <script> tag in index.html.
   Nothing here runs until the file is requested.
═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   16. CALCULATOR
═══════════════════════════════════════════════════════ */
const Calculator = {
  _expr:'',_err:false,_mode:'deg',
  setMode(m){this._mode=m;document.getElementById('mode-deg')?.classList.toggle('active',m==='deg');document.getElementById('mode-rad')?.classList.toggle('active',m==='rad');},
  toggle(){const p=document.getElementById('calc-panel');if(!p)return;p.classList.toggle('open');if(p.classList.contains('open'))this._renderHistory();},
  close(){document.getElementById('calc-panel')?.classList.remove('open');},
  /* Display-only thousands-separator formatting — "20000000" reads a
     lot easier as "20,000,000". The underlying _expr string (what
     actually gets tokenized/parsed) NEVER has commas in it; these two
     helpers are only ever used on the text shown to the student, right
     before it's written into a display element. */
  _formatNum(numStr){
    const neg = numStr.startsWith('-'); if (neg) numStr = numStr.slice(1);
    const [intPart, decPart] = numStr.split('.');
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg?'-':'') + withCommas + (decPart!==undefined ? '.'+decPart : '');
  },
  _formatDisplayExpr(expr){
    return expr.replace(/\d+(\.\d+)?/g, m => this._formatNum(m));
  },
  /* v2.9.6 — LIVE ANSWER, like the phone's own calculator: while you type, the result shows on the small line above
     ("= 625") before you press "=". Uses exactly the same parser as "=", so the two can never disagree. It stays blank while the
     expression is incomplete (e.g. "25×") or is just a number. */
  _peek(raw){
    try{
      let p=raw; const o=(p.match(/\(/g)||[]).length, c=(p.match(/\)/g)||[]).length; if(o>c) p+=')'.repeat(o-c);
      const t=this._tokenize(p); if(!t.length) return null;
      const r=this._parse(t); if(r===undefined||r===null||Number.isNaN(r)||!isFinite(r)) return null;
      return parseFloat(r.toFixed(10));
    }catch(e){ return null; }
  },
  _preview(){
    const el=document.getElementById('calc-expr'); if(!el) return;
    const raw=this._expr;
    if(!raw||/^-?[\d.]+$/.test(raw)){ el.textContent=''; return; }
    const v=this._peek(raw);
    el.textContent = v===null ? '' : '= '+this._formatNum(String(v));
  },
  input(v){
    const disp=document.getElementById('calc-result');const expr=document.getElementById('calc-expr');if(!disp)return;
    if(this._err&&v!=='C'){this._err=false;this._expr='';}
    if(v==='C'){this._expr='';this._err=false;disp.textContent='0';if(expr)expr.textContent='';return;}
    if(v==='='){this._evaluate(disp,expr);return;}
    if(this._expr.length>=80)return;
    /* '%' is deliberately excluded from isOp — it's a postfix percent
       key (see _parse below), not a chainable binary operator like
       plus, minus, multiply, or divide, so it should never trigger
       the "replace the trailing operator" merge logic below. */
    const last=this._expr.slice(-1);const isOp=['+','-','*','/'].includes(v);const lastOp=['+','*','/','^'].includes(last);
    if(isOp&&lastOp){this._expr=this._expr.slice(0,-1)+v;}else{if(!this._expr&&isOp&&v!=='-')return;this._expr+=v;}
    disp.textContent=this._expr?this._formatDisplayExpr(this._expr):'0';if(expr)expr.textContent='';
    this._preview();
  },
  /* ── Expression evaluation ──
     Previously built a JS-syntax string via a CHAIN of regex
     substitutions (turning "sin(" into "scope.sin(" etc.) and ran it
     through `new Function` — fragile by construction: substitutions
     had to happen in exactly the right order to not clobber each
     other, and it had no real concept of "implicit multiplication"
     beyond a single "digit directly before an open-paren" regex — so
     something as ordinary as `2π` (a digit immediately before the
     "pi" button, no parens involved) produced the literal text "2pi",
     which isn't valid JS and threw on every attempt. Replaced with an
     actual tokenizer + recursive-descent parser: it has a real
     concept of what counts as "a value" (number, constant, or a
     parenthesized/function result) and inserts implicit
     multiplication between any two adjacent values, not just the one
     narrow case the old regex covered. No eval of any kind. */
  _FUNCS: ['sin','cos','tan','sqrt','ln','log','abs'],
  _tokenize(raw) {
    const s = raw.replace(/\s+/g,'');
    const tokens = [];
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (c >= '0' && c <= '9' || c === '.') {
        let j = i+1;
        while (j < s.length && (s[j] >= '0' && s[j] <= '9' || s[j] === '.')) j++;
        const numStr = s.slice(i,j);
        if ((numStr.match(/\./g)||[]).length > 1) throw new Error('Bad number');
        tokens.push({ type:'num', value: parseFloat(numStr) });
        i = j;
      } else if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
        let j = i+1;
        while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
        const word = s.slice(i,j).toLowerCase();
        if (this._FUNCS.includes(word)) tokens.push({ type:'func', value: word });
        else if (word === 'pi') tokens.push({ type:'num', value: Math.PI });
        else if (word === 'e') tokens.push({ type:'num', value: Math.E });
        else throw new Error(`Unknown token "${word}"`);
        i = j;
      } else if (c === '*' && s[i+1] === '*') { tokens.push({ type:'op', value:'^' }); i += 2; }
      else if (c === '(') { tokens.push({ type:'lparen' }); i++; }
      else if (c === ')') { tokens.push({ type:'rparen' }); i++; }
      else if (c === '%') { tokens.push({ type:'percent' }); i++; }
      else if ('+-*/^'.includes(c)) { tokens.push({ type:'op', value:c }); i++; }
      else throw new Error(`Unexpected character "${c}"`);
    }
    /* Insert implicit multiplication between any two adjacent tokens
       where the first COULD end a value (number/constant/close-paren)
       and the second COULD start one (number/constant/open-paren/
       function) — covers 2(3+4), (2)(3), 2pi, pi2, (2)pi, pi(2), etc.
       all in one pass, unlike the old single-case regex. */
    const out = [];
    for (let k=0;k<tokens.length;k++) {
      const t = tokens[k];
      if (k>0) {
        const prev = tokens[k-1];
        const prevEndsValue = prev.type==='num' || prev.type==='rparen' || prev.type==='percent';
        const curStartsValue = t.type==='num' || t.type==='lparen' || t.type==='func';
        if (prevEndsValue && curStartsValue) out.push({ type:'op', value:'*' });
      }
      out.push(t);
    }
    return out;
  },
  /* Recursive-descent parser, standard precedence:
       expr   := term    (('+'|'-') term)*
       term   := power   (('*'|'/') power)*
       power  := unary ('^' power)?         (right-associative)
       unary  := '-' unary | primary
       primary:= (NUMBER | '(' expr ')' | FUNC unary) ['%']
     Each level carries an { i } cursor object mutated as tokens are
     consumed — plain and easy to reason about, no eval anywhere.

     PERCENT: '%' is a postfix key on a real calculator, not modulo —
     there's no separate modulo button on this calculator, so '%' is
     dedicated entirely to percentage math, matching what every
     physical/scientific calculator actually does with that key:
       A + B%  =  A + A×(B/100)   (increase A by B percent)
       A − B%  =  A − A×(B/100)   (decrease A by B percent)
       A × B%  =  A × (B/100)     (B percent of A)
       A ÷ B%  =  A ÷ (B/100)
       B%  alone  =  B/100
     Internally every parse function returns { n, pct } instead of a
     bare number: `n` is the numeric value (already divided by 100 the
     MOMENT a % is seen), and `pct` is only ever true when the value is
     a percent that hasn't yet been consumed into a +/-/×/÷ combination
     — i.e. exactly the cases above. As soon as a percent value takes
     part in any of those four combinations, the result reverts to a
     plain number (pct:false), so nesting more percents doesn't compound
     unpredictably. */
  _parse(tokens) {
    const pos = { i: 0 };
    const peek = () => tokens[pos.i];
    const next = () => tokens[pos.i++];
    const expect = (type) => { const t=next(); if(!t||t.type!==type) throw new Error(`Expected ${type}`); return t; };
    const val = (n, pct=false) => ({ n, pct });

    function parseExpr() {
      let v = parseTerm();
      while (peek() && peek().type==='op' && (peek().value==='+'||peek().value==='-')) {
        const op = next().value; const rhs = parseTerm();
        if (rhs.pct) v = val(op==='+' ? v.n + v.n*rhs.n : v.n - v.n*rhs.n);
        else v = val(op==='+' ? v.n + rhs.n : v.n - rhs.n);
      }
      return v;
    }
    function parseTerm() {
      let v = parsePower();
      while (peek() && peek().type==='op' && (peek().value==='*'||peek().value==='/')) {
        const op = next().value; const rhs = parsePower();
        if (op==='*') v = val(v.n * rhs.n);
        else { if (rhs.n===0) throw new Error('Division by zero'); v = val(v.n / rhs.n); }
        /* Note: whether rhs (or v) carried pct:true doesn't need special
           handling here beyond using its already-divided-by-100 `n` —
           "A × B%" and "A ÷ B%" both fall out correctly from that alone
           (see file header comment above for the worked examples). */
      }
      return v;
    }
    function parsePower() {
      const v = parseUnary();
      if (peek() && peek().type==='op' && peek().value==='^') { next(); const rhs=parsePower(); return val(Math.pow(v.n, rhs.n)); }
      return v;
    }
    function parseUnary() {
      if (peek() && peek().type==='op' && peek().value==='-') { next(); const v=parseUnary(); return val(-v.n, v.pct); }
      if (peek() && peek().type==='op' && peek().value==='+') { next(); return parseUnary(); }
      return parsePrimary();
    }
    function parsePrimary() {
      const t = peek();
      if (!t) throw new Error('Unexpected end of expression');
      let result;
      if (t.type==='num') { next(); result = val(t.value); }
      else if (t.type==='lparen') { next(); result = parseExpr(); expect('rparen'); }
      else if (t.type==='func') {
        next();
        const arg = parseUnary(); // handles the func's own "(...)" via primary, or a bare value
        let n;
        switch (t.value) {
          case 'sin': n = Calculator._mode==='deg' ? Math.sin(arg.n*Math.PI/180) : Math.sin(arg.n); break;
          case 'cos': n = Calculator._mode==='deg' ? Math.cos(arg.n*Math.PI/180) : Math.cos(arg.n); break;
          case 'tan': n = Calculator._mode==='deg' ? Math.tan(arg.n*Math.PI/180) : Math.tan(arg.n); break;
          case 'sqrt': if (arg.n<0) throw new Error('sqrt of negative'); n = Math.sqrt(arg.n); break;
          case 'ln': n = Math.log(arg.n); break;
          case 'log': n = Math.log10(arg.n); break;
          case 'abs': n = Math.abs(arg.n); break;
          default: throw new Error('Unknown function');
        }
        result = val(n);
      } else {
        throw new Error('Unexpected token');
      }
      /* Postfix '%' — divide by 100 and mark as pct so the enclosing
         +/-/×/÷ (if any) can apply the right convention above. A bare
         percent with nothing around it (e.g. just "50%" then "=")
         simply displays as 0.5, same as a real calculator. */
      if (peek() && peek().type==='percent') { next(); result = val(result.n/100, true); }
      return result;
    }

    const final = parseExpr();
    if (pos.i < tokens.length) throw new Error('Unexpected trailing tokens');
    return final.n;
  },
  _evaluate(disp,exprEl){
    if(!this._expr)return;const raw=this._expr;
    try{
      /* Auto-close any still-open parens as a UX convenience (typing
         "sin(30" and hitting "=" without bothering to close it should
         still work, same as before). */
      let padded = raw;
      const o=(padded.match(/\(/g)||[]).length, c=(padded.match(/\)/g)||[]).length;
      if (o>c) padded += ')'.repeat(o-c);
      const tokens = this._tokenize(padded);
      if (!tokens.length) throw new Error('Empty expression');
      const result = this._parse(tokens);
      if(result===undefined||result===null||Number.isNaN(result))throw new Error('Invalid');
      if(!isFinite(result))throw new Error('Division by zero');
      const rounded=parseFloat(result.toFixed(10));
      if(exprEl)exprEl.textContent=this._formatDisplayExpr(raw)+' =';disp.textContent=this._formatNum(String(rounded));
      Store.addCalcHist({expr:raw,result:rounded});this._renderHistory();this._expr=String(rounded);this._err=false;
    }catch(err){console.warn('[Calculator] eval error:',err?.message||err);disp.textContent='Math Error';this._err=true;this._expr='';if(exprEl)exprEl.textContent='';}
  },
  backspace(){if(this._err){this._err=false;this._expr='';}if(!this._expr)return;this._expr=this._expr.slice(0,-1);const d=document.getElementById('calc-result');if(d)d.textContent=this._expr?this._formatDisplayExpr(this._expr):'0';this._preview();},
  _renderHistory(){
    const hist=Store.getCalcHist();const w=document.getElementById('calc-history');const list=document.getElementById('calc-hist-list');if(!w||!list)return;
    if(!hist.length){w.style.display='none';return;}
    w.style.display='block';
    list.innerHTML=hist.map(h=>`<div class="hist-entry" data-val="${h.result}">${_safe(this._formatDisplayExpr(h.expr))} = <span>${this._formatNum(String(h.result))}</span></div>`).join('');
    list.querySelectorAll('.hist-entry').forEach(el=>{el.addEventListener('click',()=>{const d=document.getElementById('calc-result');this._expr=el.dataset.val;this._err=false;if(d)d.textContent=this._formatDisplayExpr(this._expr);});});
  },
};
