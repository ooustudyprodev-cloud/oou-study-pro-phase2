/* ═══════════════════════════════════════════════════════
   LAZY MODULE — AI tools (PDF Summarizer, Explain More, AI Study Chat) — loaded the first time one is used.
   Loaded with the app by a normal <script> tag in index.html.
   Nothing here runs until the file is requested.
═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   12.5 AI ERROR MESSAGES — shared by PDFSummarizer (legacy one-shot)
   and StudyChat (persistent chat), so both surface identical,
   accurate reasons for a failed Gemini request instead of drifting
   apart or duplicating this mapping in two places.
═══════════════════════════════════════════════════════ */
const AIErrors = {
  explain(err) {
    const status = err?._status;
    if (err?.noKey || err?.message === 'NO_AI_KEY') return '⚠ AI Study Assistant is not set up yet — admin needs to add a Gemini key in ai-config.js.';
    if (status === 400) return '⚠ The AI service rejected this request (HTTP 400). Admin: check the key and model name in ai-config.js.';
    if (status === 401 || status === 403) return `⚠ The AI key was rejected (HTTP ${status}) — it is invalid, expired, restricted to a different website, or the Generative Language API is off. Admin: check the key in ai-config.js.`;
    if (status === 404) return '⚠ The AI model name was not found. Admin: check the model name in ai-config.js.';
    if (status === 429) return '⚠ The AI service is temporarily rate-limited on every key right now — please wait a minute and try again.';
    if (status >= 500) return `⚠ Google's AI service had a temporary problem (HTTP ${status}). Please try again in a moment.`;
    if (status) return `⚠ The AI service returned an error (HTTP ${status}). Admin: check the key/model in ai-config.js.`;
    if (err?.message && !err.message.includes('API error')) return '⚠ Could not reach the AI service — check your internet connection and try again.';
    return '⚠ Request failed.';
  },
};

/* ═══════════════════════════════════════════════════════
   13. PDF SUMMARIZER
═══════════════════════════════════════════════════════ */
const PDFSummarizer = {
  open(){ const m=document.getElementById('pdf-modal'); if(m){m.classList.add('open');document.body.style.overflow='hidden';} this._reset(); },
  close(){ const m=document.getElementById('pdf-modal'); if(m){m.classList.remove('open');document.body.style.overflow='';} },
  _reset(){ const out=document.getElementById('pdf-output'); if(out) out.innerHTML='<p class="pdf-placeholder">Upload a PDF (max 10 pages), then choose what you want from it above.</p>'; const inp=document.getElementById('pdf-file-input'); if(inp) inp.value=''; const lbl=document.getElementById('pdf-file-label'); if(lbl) lbl.textContent='No file selected'; this._extractedText=''; this._fileName=''; this._hideActions(); },
  showHistory(){
    const uid=App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon';
    const courseCode=App.state.course||'general';
    const history=Store.getPDFHistory(uid,courseCode);
    const out=document.getElementById('pdf-output');
    if(!out) return;
    if(!history.length){out.innerHTML='<p class="pdf-placeholder">No saved summaries for this course yet.</p>';return;}
    out.innerHTML=`<div style="font-size:0.75rem;color:var(--gold-400);font-weight:700;margin-bottom:10px">📚 Saved Summaries — ${courseCode}</div>`+
      history.map((h,i)=>`<div style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:12px;margin-bottom:10px">
        <div style="font-size:0.6875rem;color:var(--text-300);margin-bottom:6px">${h.filename} &nbsp;•&nbsp; ${new Date(h.ts).toLocaleDateString('en-NG')}</div>
        <div style="font-size:0.7812rem;color:var(--text-200);max-height:120px;overflow-y:auto;line-height:1.6">${(h.summary||'').replace(/\n/g,'<br>').slice(0,400)}${h.summary&&h.summary.length>400?'…':''}</div>
        <button onclick="PDFSummarizer.expandHistory(${i})" style="margin-top:8px;font-size:0.6875rem;color:var(--gold-400);background:none;border:none;cursor:pointer">Read full →</button>
      </div>`).join('');
  },
  expandHistory(i){
    const uid=App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon';
    const courseCode=App.state.course||'general';
    const h=Store.getPDFHistory(uid,courseCode)[i];
    if(!h) return;
    const out=document.getElementById('pdf-output');
    if(out) out.innerHTML=`<div class="pdf-result">
      <div class="pdf-result-hdr">📋 ${h.filename}</div>
      <div class="pdf-result-body">${(h.summary||'').replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>')}</div>
      <button onclick="PDFSummarizer.showHistory()" style="width:100%;margin-top:10px;padding:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:var(--text-200);font-size:0.75rem;cursor:pointer">← Back to list</button>
    </div>`;
  },

  _extractedText: '',
  _fileName: '',

  onFileSelect(input){
    if(!input.files||!input.files[0]){ this._hideActions(); return; }
    const file=input.files[0];
    if(file.type!=='application/pdf'){showToast('⚠ PDF files only.',3000);input.value='';return;}
    const lbl=document.getElementById('pdf-file-label'); if(lbl) lbl.textContent=`📄 ${file.name}`;
    this._fileName=file.name;
    this._extractedText='';
    this._hideActions();
    this._readPDF(file);
  },

  /* Client-side text extraction via PDF.js — nothing leaves the browser
     at this stage. Only the extracted plain text (not the raw file) is
     later sent to Gemini, which keeps requests smaller/cheaper too. */
  async _readPDF(file){
    const out=document.getElementById('pdf-output');
    if(out) out.innerHTML='<div class="pdf-loading"><span class="spinner" style="border-top-color:var(--gold-500)"></span> Reading PDF…</div>';
    try{
      await Lazy.pdfjs();
      if(typeof pdfjsLib==='undefined') throw new Error('PDF.js not loaded');
      const buf=await file.arrayBuffer();
      const pdf=await pdfjsLib.getDocument({data:buf}).promise;
      const maxPages=Math.min(pdf.numPages,10);
      let text='';
      for(let i=1;i<=maxPages;i++){
        const page=await pdf.getPage(i);
        const content=await page.getTextContent();
        text+=content.items.map(it=>it.str).join(' ')+'\n\n';
      }
      this._extractedText=text.trim().slice(0,60000); /* keep prompt size sane */
      if(!this._extractedText){
        if(out) out.innerHTML='<p class="pdf-placeholder">⚠ Couldn\'t find readable text in this PDF — it may be a scanned image rather than typed text. Try a different file.</p>';
        return;
      }
      this._showActions();
      if(out) out.innerHTML=`<p class="pdf-placeholder">✓ PDF read (${maxPages} page${maxPages!==1?'s':''}${pdf.numPages>10?', capped at 10':''}). Pick what you need above. ⬆</p>`;
    }catch(err){
      console.error('PDF read error:',err);
      if(out) out.innerHTML='<p class="pdf-placeholder">⚠ Could not read this PDF. Try another file.</p>';
    }
  },

  _showActions(){ const m=document.getElementById('pdf-action-menu'); if(m) m.style.display='block'; },
  _hideActions(){ const m=document.getElementById('pdf-action-menu'); if(m) m.style.display='none'; },

  _prompts(courseCode,courseName){
    return {
      full: `You are an expert academic tutor helping Nigerian university students at Olabisi Onabanjo University (OOU) prepare for their exams. The student uploaded study material for ${courseCode} — ${courseName}.

Your task: Produce a thorough, exam-focused study summary that EXPLAINS concepts, not just lists them.

Structure your response exactly like this:

## 📌 Main Topics Covered
For each major topic: 2-3 sentences explaining what it is and why it matters for this course.

## 🔑 Key Definitions & Concepts
For each important term: the definition PLUS a simple plain-English explanation a student can remember under exam pressure.

## 📐 Formulas, Processes & Methods
For each formula or method: write it out, explain what each part means, and give a realistic example.

## ⚠️ Common Exam Traps
Concepts students commonly confuse or get wrong. Be specific to this subject.

## 🎯 Likely Exam Questions
8-10 specific questions likely to appear in OOU exams for this course, covering both essay/theory and calculations.

## 📝 Quick Revision Summary
The 10 most critical points to memorize before the exam — what a student must know cold.

Write in clear, direct language. Explain, do not copy.`,

      summary: `Give a clear, concise summary of the main ideas in this material for a ${courseCode} (${courseName}) student at OOU. Organize it under short headings. Keep it to the essential points only — this should be quick to read, not exhaustive.`,

      lecturer: `Explain this material the way a friendly, clear lecturer would explain it out loud to a ${courseCode} (${courseName}) class at OOU — plain language, real examples, connecting ideas together, as if teaching it for the very first time to someone who's never seen it before.`,

      cbt: `Generate exactly 20 multiple-choice CBT-style practice questions based on this material, for a ${courseCode} (${courseName}) student at OOU. Number them 1-20. For each: the question, four options labeled A-D, and clearly mark the correct answer directly under it like "Answer: B".`,

      flashcards: `Create flashcards from this material for a ${courseCode} (${courseName}) student. Format each one as "Q: ... " on one line and "A: ..." on the next. Cover only the most exam-relevant terms and ideas — quality over quantity.`,

      formulas: `Extract every formula, equation, or calculation method in this material relevant to ${courseCode} (${courseName}). For each: write the formula clearly, explain what each symbol/variable stands for, and give one short worked example.`,

      definitions: `List and clearly define every important term or concept in this material relevant to ${courseCode} (${courseName}). Format as "Term — definition" in plain, exam-ready language a student can memorize quickly.`,
    };
  },

  _busy: false,
  async runAction(action){
    /* In-flight lock — was the actual self-inflicted amplifier behind
       the rate-limit errors: none of the 7 buttons were ever disabled
       while a request was running, so an impatient re-tap (or tapping
       a second action) fired a completely separate parallel request
       against the same shared quota instead of just one. */
    if (this._busy) { showToast('⚠ Still working on your last request — please wait for it to finish.', 2500); return; }

    const uid=App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon';
    if(!Store.canUsePDF(uid)){
      const limit=Store._pdfLimit(uid);
      showToast(`⚠ Daily limit reached (${limit}/day). ${Store.aiTierLabel(uid)==='plus'?'Try again tomorrow, or tap 👑 for an Exam Pass (unlimited uses).':'Tap 👑 to upgrade to Plus or get an Exam Pass for more daily uses.'}`,5000);
      return;
    }
    if(!this._extractedText){ showToast('⚠ Upload a PDF first.',2500); return; }

    this._busy = true;
    const btns = document.querySelectorAll('.pdf-action-btn');
    btns.forEach(b => { b.disabled = true; b.style.opacity = '0.5'; b.style.cursor = 'not-allowed'; });
    const unlock = () => {
      this._busy = false;
      btns.forEach(b => { b.disabled = false; b.style.opacity = ''; b.style.cursor = ''; });
    };

    const out=document.getElementById('pdf-output');
    if(out) out.innerHTML='<div class="pdf-loading"><span class="spinner" style="border-top-color:var(--gold-500)"></span> Thinking… 10–20 seconds</div>';

    const courseCode=App.state.course||'your course';
    const crsObj=App.state.course?Catalog.getLiveCourses().find(c=>c.code===App.state.course):null;
    const courseName=crsObj?crsObj.name:courseCode;
    const prompt=this._prompts(courseCode,courseName)[action]||this._prompts(courseCode,courseName).summary;
    const fullPrompt=`${prompt}\n\n---\nSTUDY MATERIAL:\n${this._extractedText}`;

    try{
      /* Calls the serverless function proxy instead of Gemini directly
         — the API key lives server-side only, never shipped to the
         browser. Works on either Netlify or Vercel — see callAiProxy
         above. */
      const response=await callGemini({ prompt: fullPrompt, model: Config.geminiModel });
      if(!response.ok){
        const errBody=await response.text();
        console.error('Gemini API error:',response.status,errBody);
        const e=new Error(`API error ${response.status} — ${errBody.slice(0,200)}`);
        e._status=response.status;
        throw e;
      }
      const data=await response.json();
      const text=(data.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n');
      Store.recordPDFUse(uid);
      const resultHtml=text.replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>').replace(/^#{1,3} (.+)$/gm,'<h4>$1</h4>');
      const courseKey=App.state.course||'general';
      Store.addPDFHistory(uid,courseKey,{filename:this._fileName,summary:text,course:courseKey});
      const usesLeft=Store.pdfUsesLeft(uid);
      const actionLabels={full:'Full Summary',summary:'Quick Summary',lecturer:'Lecturer Explanation',cbt:'20 CBT Questions',flashcards:'Flashcards',formulas:'Key Formulas',definitions:'Important Definitions'};
      if(out) out.innerHTML=`<div class="pdf-result">
        <div class="pdf-result-hdr">📋 ${actionLabels[action]||'Result'} — ${this._fileName} <span style="font-size:0.625rem;opacity:0.7">${usesLeft} use${usesLeft!==1?'s':''} left today</span></div>
        <div class="pdf-result-body">${resultHtml}</div>
        <div class="pdf-result-note">⚠ AI output is a study aid. Cross-reference with your lecturer's material.</div>
        <button onclick="PDFSummarizer.showHistory()" style="width:100%;margin-top:10px;padding:9px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);border-radius:8px;color:var(--text-200);font-size:0.75rem;cursor:pointer">📚 View Past Results for this Course</button>
      </div>`;
    }catch(err){
      console.error('AI request error:',err);
      const msg = AIErrors.explain(err);
      if(out) out.innerHTML=`<p style="color:var(--red)">${msg}</p>`;
    } finally {
      unlock();
    }
  },
};

/* ═══════════════════════════════════════════════════════
   13.1 AI STUDY ASSISTANT — persistent chat
   Rebuild of the one-shot PDFSummarizer modal into a ChatGPT-style
   persistent chat (Template 5 direction — chat + attachments, plus
   the sidebar design from the approved mockups for session history).

   Reuses, rather than re-implements:
     - PDFSummarizer._prompts() for the 7 Quick Start prompt bodies
     - PDFSummarizer's own PDF.js text-extraction approach for PDF
       attachments (extract text client-side, send text — not raw
       bytes — to Gemini; keeps requests small/cheap and matches the
       one-shot summarizer's existing, already-working approach)
     - AIErrors.explain() for error messages
     - Store.canUsePDF/recordPDFUse/pdfUsesLeft — the SAME shared daily
       counter as the one-shot summarizer (by design: one quota, both
       surfaces spend from it)

   Gating: the chat UI itself is open to every tier (free/badge/plus)
   — it's only the daily message count that differs (1/3/10). Only
   the SESSION LIST and each session's messages are private per
   student (Store.getAiSessions/setAiSessions → one Supabase doc per
   student, capped in size — see _persist below).
═══════════════════════════════════════════════════════ */
/* ═══════════════════════════════════════════════════════
   12.6 NETWORK SPEED — shows the device's actual current connection
   quality (not a fixed/guessed number) so a slow AI reply reads as
   "your network is the bottleneck right now" instead of looking like
   the app itself is broken. Uses the standard Network Information API
   (navigator.connection) — Chrome/Android only; Safari/Firefox don't
   implement it, so the indicator just stays hidden there rather than
   showing a fabricated number.
═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   12.5 EXPLAIN MORE — per-question AI explanation on the CBT review
   screen. Reads straight off the already-rendered review item's own
   DOM (question/answer/why) instead of needing a second data path —
   works identically whether the button is inside the live post-quiz
   review or the past-attempt modal, since both use the exact same
   _reviewItemHtml markup. Shares the same daily AI quota as the PDF
   Summarizer / AI Study Assistant (Store.canUsePDF/recordPDFUse) —
   one quota across every AI feature, not a separate counter per
   feature a student would have to learn.
═══════════════════════════════════════════════════════ */
const ExplainMore = {
  _busy: false,
  async run(btn, qi) {
    if (this._busy) { showToast('⚠ Still working on the last explanation — please wait.', 2200); return; }
    const uid = App.state.user ? (App.state.user.code||App.state.user.username||'anon') : 'anon';
    if (!Store.canUsePDF(uid)) {
      const tier = Store.aiTierLabel(uid);
      showToast(`⚠ Daily AI limit reached. ${tier==='plus'?'Try again tomorrow, or tap 👑 for an Exam Pass (unlimited).':'Tap 👑 to upgrade for more daily uses.'}`, 5000);
      return;
    }
    const item = btn.closest('.rev-item'); if (!item) return;
    const out = item.querySelector('.explain-more-out'); if (!out) return;

    const qText   = item.querySelector('.rev-q')?.textContent?.trim() || '';
    const lines    = Array.from(item.querySelectorAll('.rev-line')).map(l=>l.textContent.trim()).join('\n');
    const whyText  = item.querySelector('.rev-why')?.textContent?.replace(/^Explanation:|^Model Answer:/,'').trim() || '';

    this._busy = true;
    btn.disabled = true; btn.style.opacity = '0.5';
    out.innerHTML = `<div class="pdf-loading" style="margin-top:8px"><span class="spinner" style="border-top-color:#6B8F71"></span> Thinking… a few seconds</div>`;

    /* The actual prompt — ELI10 first (plain language, a relatable
       analogy, zero jargon), THEN a proper deeper pass building on
       that same explanation for real understanding, not just two
       unrelated paragraphs bolted together. */
    const prompt = `You are an expert university tutor helping a Nigerian undergraduate understand a question they just answered on a CBT (computer-based test) practice quiz.

QUESTION: ${qText}
${lines}
EXISTING SHORT EXPLANATION: ${whyText}

Write your response in exactly two clearly-labeled parts:

**Like I'm 10:** Explain the core idea in the simplest possible plain language — short sentences, a relatable everyday analogy, zero jargon. Someone with no background in the subject should fully get it from this alone.

**The Full Picture:** Now build on that same explanation with the real depth a university student actually needs — the correct terminology, WHY the correct answer is right and the other options are wrong, and the underlying concept it's testing, so they could answer a differently-worded version of this question too, not just memorize this one.

Keep the whole response focused and readable on a phone screen — no filler, no restating the question back.`;

    try {
      const response = await callGemini({ prompt, model: Config.geminiModel });
      if (!response.ok) {
        const errBody = await response.text();
        const e = new Error(`API error ${response.status} — ${errBody.slice(0,200)}`); e._status = response.status;
        throw e;
      }
      const data = await response.json();
      const text = (data.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n');
      Store.recordPDFUse(uid);
      const html = text.replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>');
      out.innerHTML = `<div class="pdf-result" style="margin-top:8px"><div class="pdf-result-body">${html}</div><div class="pdf-result-note">⚠ AI output is a study aid — cross-reference with your lecturer's material.</div></div>`;
      btn.style.display = 'none';
    } catch (err) {
      console.error('[ExplainMore] failed:', err);
      out.innerHTML = `<div style="margin-top:8px;color:var(--text-300);font-size:0.75rem">${AIErrors.explain(err)}</div>`;
    } finally {
      this._busy = false; btn.disabled = false; btn.style.opacity = '';
    }
  },
};

const StudyChat = {
  _sessions: [],          // newest-first
  _activeId: null,
  _pendingAttachment: null, // { kind:'image', name, mime, size, dataUrl } | { kind:'pdf_text', name, size, text }
  _busy: false,
  _primed: false,

  _uid() { const u=App.state.user; return u?(u.code||u.username||'anon'):'anon'; },

  async open() {
    Router.go('s-aichat');
    /* Both floating buttons are meant to float over course/dashboard
       screens, not over this full-screen chat — hide them for the
       duration, and close the calculator panel if it happened to be
       open already. */
    document.getElementById('btn-pdf-summarizer')?.style && (document.getElementById('btn-pdf-summarizer').style.display='none');
    document.getElementById('calc-fab')?.classList.remove('visible');
    document.getElementById('calc-panel')?.classList.remove('open');
    if (!this._primed) {
      this._primed = true;
      await Promise.all([ Store.primeAiSessions(this._uid()), Store.primeAiUsage(this._uid()) ]);
    }
    this._sessions = Store.getAiSessions(this._uid());
    if (!this._activeId) this._renderEmptyState();
    else this._renderMessages();
    this._renderUsageBadge();
    this.closeSidebar();
  },

  close() {
    /* Return to wherever the FAB was opened from — a course if one's
       open, dashboard otherwise. Mirrors CourseScreen.goBack's own
       fallback logic exactly. Restore whichever FABs belong on that
       screen (calc-fab is global to every logged-in screen; the PDF
       Summarizer FAB only belongs on a course screen). */
    document.getElementById('calc-fab')?.classList.add('visible');
    if (App.state.course) {
      document.getElementById('btn-pdf-summarizer')?.style && (document.getElementById('btn-pdf-summarizer').style.display='flex');
      Router.go('s-course');
    } else {
      Dashboard.render(); Router.go('s-dash');
    }
  },

  _courseCtx() {
    const courseCode = App.state.course || 'your course';
    const crsObj = App.state.course ? Catalog.getLiveCourses().find(c=>c.code===App.state.course) : null;
    return { courseCode, courseName: crsObj ? crsObj.name : courseCode };
  },

  /* ── Sidebar: Saved Summaries (per-session history) ── */
  openSidebar() {
    const panel=document.getElementById('aichat-sidebar'); const ov=document.getElementById('aichat-sidebar-overlay');
    if(!panel) return;
    this._renderSidebarList();
    panel.classList.add('open'); if(ov) ov.classList.add('open');
  },
  closeSidebar() {
    document.getElementById('aichat-sidebar')?.classList.remove('open');
    document.getElementById('aichat-sidebar-overlay')?.classList.remove('open');
  },
  filterSidebar(inputEl) {
    const q=(inputEl.value||'').toLowerCase().trim();
    document.querySelectorAll('.aichat-session-row').forEach(row=>{
      row.style.display = !q || row.dataset.search.includes(q) ? 'flex' : 'none';
    });
  },
  _relTime(ts) {
    const diff = Date.now()-ts;
    const mins = Math.floor(diff/60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins/60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs/24);
    if (days < 7) return `${days}d ago`;
    return new Date(ts).toLocaleDateString('en-NG');
  },
  _renderSidebarList() {
    const el=document.getElementById('aichat-sidebar-list'); if(!el) return;
    if (!this._sessions.length) { el.innerHTML='<p style="font-size:0.75rem;color:var(--text-300);padding:14px 4px">No saved summaries yet — start a conversation and it\'ll show up here.</p>'; return; }
    el.innerHTML = this._sessions.map(s=>{
      const lastMsg = (s.messages||[]).slice(-1)[0];
      const snippet = (lastMsg?.text||'').replace(/\n/g,' ').slice(0,70);
      return `<div class="aichat-session-row" data-search="${_esc((s.title+' '+snippet).toLowerCase())}" onclick="StudyChat.openSession('${s.id}')">
        <span class="aichat-session-icon">📄</span>
        <div class="aichat-session-body">
          <div class="aichat-session-title">${_esc(s.title)}</div>
          <div class="aichat-session-snippet">${_esc(snippet)}${snippet.length>=70?'…':''}</div>
        </div>
        <span class="aichat-session-time">${this._relTime(s.updatedAt||s.createdAt)}</span>
      </div>`;
    }).join('');
  },
  clearAllHistory() {
    if (!confirm('Delete every saved AI Study Assistant conversation? This cannot be undone.')) return;
    this._sessions = [];
    this._activeId = null;
    Store.setAiSessions(this._uid(), []);
    this._renderSidebarList();
    this._renderEmptyState();
    showToast('✓ All saved conversations cleared.');
  },
  newSession() {
    this._activeId = null;
    this._pendingAttachment = null;
    this._renderAttachmentChip();
    this._renderEmptyState();
    this.closeSidebar();
  },
  openSession(id) {
    this._activeId = id;
    this._pendingAttachment = null;
    this._renderAttachmentChip();
    this._renderMessages();
    this.closeSidebar();
  },
  _activeSession() { return this._sessions.find(s=>s.id===this._activeId) || null; },

  /* ── Rendering ── */
  /* The daily counter actually resets on a UTC date change (see
     Store.getPDFUsage's `new Date().toISOString().slice(0,10)` check)
     — for a Nigerian student (WAT, UTC+1) that's 1:00 AM local time,
     not midnight. This computes the real next-UTC-midnight moment and
     lets the browser format it in the student's own local time, so
     "Resets at ___" always matches when the counter actually resets,
     never a cosmetic guess. */
  _nextResetTime() {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()+1, 0, 0, 0));
  },
  _renderUsageBadge() {
    const uid=this._uid();
    const el=document.getElementById('aichat-usage-badge'); if(!el) return;
    const tier=Store.aiTierLabel(uid);
    const limit=Store._pdfLimit(uid);
    const tierLabel = tier==='exampass' ? '🔥 Exam Pass' : tier==='plus' ? '💎 Plus' : tier==='badge' ? '⭐ Badge' : '🆓 Free';
    const resetLine = `<span class="aichat-reset-line">Resets ${this._nextResetTime().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</span>`;
    if (!isFinite(limit)) {
      /* Exam Pass — genuinely unlimited, so "% used" and a reset time
         don't mean anything here; just say so plainly. */
      el.innerHTML = `<span>${tierLabel} — Unlimited today</span>`;
    } else {
      const used = Store.getPDFUsage(uid).count;
      const left = Math.max(0, limit-used);
      const pctUsed = limit>0 ? Math.min(100, Math.round((used/limit)*100)) : 100;
      el.innerHTML = `<span>${tierLabel} — ${pctUsed}% of limit used (${left}/${limit} left)</span>${resetLine}`;
    }
    /* The crown always stays tappable — even a Plus/Exam Pass student
       may want to check other tier pricing or extend their access, so
       it no longer hides once someone's on a paid tier. */
  },
  _renderEmptyState() {
    const el=document.getElementById('aichat-messages'); if(!el) return;
    el.innerHTML = `<div class="aichat-empty">
      <div class="aichat-empty-icon">🤖</div>
      <div class="aichat-empty-title">Hello! I'm your AI Study Assistant.</div>
      <div class="aichat-empty-sub">Ask me anything, attach a note/PDF to discuss, or tap a Quick Start prompt below.</div>
    </div>`;
    this._renderQuickStart();
  },
  _bubbleHtml(m) {
    const isUser = m.role==='user';
    const bodyHtml = (m.text||'').replace(/\n/g,'<br>').replace(/\*\*(.*?)\*\*/g,'<strong>$1</strong>').replace(/^#{1,3} (.+)$/gm,'<h4>$1</h4>');
    let attHtml = '';
    if (m.attachment) {
      const a = m.attachment;
      if (a.kind === 'image' && a.dataUrl) {
        attHtml = `<div class="aichat-att-image"><img src="${a.dataUrl}" alt="${_esc(a.name)}"><div class="aichat-att-caption">📎 ${_esc(a.name)}</div></div>`;
      } else if (a.removed) {
        attHtml = `<div class="aichat-att-pill">📎 ${_esc(a.name)} <em>(removed to save space)</em></div>`;
      } else if (a.kind === 'pdf_text' && a.text) {
        attHtml = `<div class="aichat-att-pill">📄 ${_esc(a.name)}</div><div class="aichat-att-pdf-excerpt">${_esc(a.text.slice(0,600))}${a.text.length>600?'…':''}</div>`;
      } else {
        attHtml = `<div class="aichat-att-pill">📎 ${_esc(a.name)}</div>`;
      }
    }
    return `<div class="aichat-bubble-row ${isUser?'user':'ai'}">
      <div class="aichat-bubble ${isUser?'user':'ai'}">
        ${attHtml}
        <div class="aichat-bubble-text">${bodyHtml}</div>
      </div>
    </div>`;
  },
  _renderMessages() {
    const el=document.getElementById('aichat-messages'); if(!el) return;
    const s=this._activeSession();
    if (!s || !s.messages.length) { this._renderEmptyState(); return; }
    el.innerHTML = s.messages.map(m=>this._bubbleHtml(m)).join('');
    this._renderQuickStart();
    el.scrollTop = el.scrollHeight;
  },
  _QUICK_START: [
    { action:'full',        label:'📚 Full Summary' },
    { action:'summary',     label:'📖 Quick Summary' },
    { action:'lecturer',    label:'📝 Explain Like a Lecturer' },
    { action:'cbt',         label:'❓ 20 CBT Questions' },
    { action:'flashcards',  label:'🧠 Flashcards' },
    { action:'formulas',    label:'📌 Key Formulas' },
    { action:'definitions', label:'📚 Important Definitions' },
  ],
  _renderQuickStart() {
    const el=document.getElementById('aichat-quickstart'); if(!el) return;
    el.innerHTML = this._QUICK_START.map(q=>`<button type="button" class="aichat-qs-btn" onclick="StudyChat.sendQuickStart('${q.action}')" ${this._busy?'disabled':''}>${q.label}</button>`).join('');
  },
  _renderAttachmentChip() {
    const el=document.getElementById('aichat-att-chip'); if(!el) return;
    if (!this._pendingAttachment) { el.style.display='none'; el.innerHTML=''; return; }
    el.style.display='flex';
    el.innerHTML = `<span>📎 ${_esc(this._pendingAttachment.name)}</span><button type="button" onclick="StudyChat.removeAttachment()" aria-label="Remove attachment">&times;</button>`;
  },

  /* ── Attachments ── */
  onAttachClick() { document.getElementById('aichat-file-input')?.click(); },
  async onFileSelect(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    const isPDF = file.type === 'application/pdf';
    if (!isImage && !isPDF) { showToast('⚠ Only images or PDF files can be attached.', 3000); return; }
    if (file.size > Config.aiMaxAttachmentBytes) {
      showToast(`⚠ File too large — please attach something under ${Math.round(Config.aiMaxAttachmentBytes/1024)}KB.`, 4000);
      return;
    }
    if (isImage) {
      const dataUrl = await new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file); });
      this._pendingAttachment = { kind:'image', name:file.name, mime:file.type, size:file.size, dataUrl };
      this._renderAttachmentChip();
      showToast('✓ Image attached — ask a question or tap a Quick Start.');
      return;
    }
    /* PDF — reuse PDFSummarizer's own client-side PDF.js extraction
       approach (10-page cap, 60k-char cap) rather than re-implementing
       it, and rather than sending raw PDF bytes to Gemini. */
    showToast('Reading PDF…', 1500);
    try {
      await Lazy.pdfjs();
      if (typeof pdfjsLib === 'undefined') throw new Error('PDF.js not loaded');
      const buf = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
      const maxPages = Math.min(pdf.numPages, 10);
      let text = '';
      for (let i=1; i<=maxPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map(it=>it.str).join(' ') + '\n\n';
      }
      text = text.trim().slice(0,60000);
      if (!text) { showToast('⚠ Couldn\'t find readable text in this PDF — it may be a scanned image.', 4000); return; }
      this._pendingAttachment = { kind:'pdf_text', name:file.name, size:file.size, text };
      this._renderAttachmentChip();
      showToast('✓ PDF read — ask a question or tap a Quick Start.');
    } catch (e) {
      console.error('Chat PDF read error:', e);
      showToast('⚠ Could not read this PDF. Try another file.', 3500);
    }
  },
  removeAttachment() { this._pendingAttachment = null; this._renderAttachmentChip(); },

  /* ── Sending ── */
  sendQuickStart(action) {
    const { courseCode, courseName } = this._courseCtx();
    const prompt = PDFSummarizer._prompts(courseCode, courseName)[action];
    const label = (this._QUICK_START.find(q=>q.action===action)||{}).label || 'Quick Start';
    this.send(prompt, label.replace(/^[^\s]+\s/,'')); // drop the leading emoji for the bubble/title text
  },
  async send(overrideText, displayLabel) {
    if (this._busy) return;
    const inputEl = document.getElementById('aichat-input');
    const text = (overrideText !== undefined ? overrideText : (inputEl?.value || '')).trim();
    if (!text && !this._pendingAttachment) return;

    const uid = this._uid();
    if (!Store.canUsePDF(uid)) {
      const tier = Store.aiTierLabel(uid);
      const limit = Store._pdfLimit(uid);
      const upsell = tier==='plus' ? ' Tap 👑 for an Exam Pass for unlimited uses this week.' : ' Tap 👑 above to upgrade for more daily uses.';
      showToast(`⚠ Daily limit reached (${limit}/day).${upsell}`, 5500);
      return;
    }

    this._busy = true;
    if (inputEl) inputEl.value = '';
    document.getElementById('aichat-send-btn')?.setAttribute('disabled','true');
    this._renderQuickStart();

    /* Ensure there's an active session to append to. */
    let s = this._activeSession();
    if (!s) {
      s = { id: 'sess_'+Date.now()+'_'+Math.random().toString(36).slice(2,7), title: (displayLabel || text || 'New conversation').slice(0,60), createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
      this._sessions.unshift(s);
      this._activeId = s.id;
    }

    /* Full attachment content is saved (not just the filename) so a
       reopened session still shows the actual image/PDF excerpt — see
       Config.aiMaxAttachmentBytes (per-file cap) and _persist() below
       (whole-doc cap, oldest attachments pruned first if needed). PDF
       text is trimmed to a shorter excerpt for storage/redisplay —
       the full extracted text was already spent on the AI request
       above and doesn't need to be duplicated in full for a re-view. */
    let attForDisplay = null;
    if (this._pendingAttachment?.kind === 'image') {
      attForDisplay = { kind:'image', name:this._pendingAttachment.name, mime:this._pendingAttachment.mime, dataUrl:this._pendingAttachment.dataUrl };
    } else if (this._pendingAttachment?.kind === 'pdf_text') {
      attForDisplay = { kind:'pdf_text', name:this._pendingAttachment.name, text:this._pendingAttachment.text.slice(0,4000) };
    }
    const userMsg = { role:'user', text: displayLabel ? `${displayLabel}` : text, attachment: attForDisplay, ts: Date.now() };
    s.messages.push(userMsg);
    s.updatedAt = Date.now();
    this._renderMessages();

    const el = document.getElementById('aichat-messages');
    if (el) el.insertAdjacentHTML('beforeend', `<div class="aichat-bubble-row ai" id="aichat-typing"><div class="aichat-bubble ai"><span class="aichat-typing-dots">●●●</span></div></div>`);
    if (el) el.scrollTop = el.scrollHeight;

    /* Build Gemini `contents` — full turn history so far (mapped to
       Gemini's user/model roles), with the CURRENT turn's parts
       carrying: the course-aware instruction text, any attached PDF's
       extracted text appended inline (matches PDFSummarizer's own
       working prompt pattern), and — for an image attachment —
       inline image data alongside the text. */
    const { courseCode, courseName } = this._courseCtx();
    const priorTurns = s.messages.slice(0,-1).map(m => ({ role: m.role==='user'?'user':'model', parts:[{ text: m.text||'' }] }));

    let currentText = text || (displayLabel || 'Please help with this.');
    if (!displayLabel) {
      currentText = `You are an expert academic tutor helping a Nigerian university student at Olabisi Onabanjo University (OOU) with ${courseCode} (${courseName}). Answer clearly and directly.\n\n${text}`;
    }
    if (this._pendingAttachment?.kind === 'pdf_text') {
      currentText += `\n\n---\nATTACHED STUDY MATERIAL (${this._pendingAttachment.name}):\n${this._pendingAttachment.text}`;
    }
    const currentParts = [{ text: currentText }];
    if (this._pendingAttachment?.kind === 'image') {
      const base64 = this._pendingAttachment.dataUrl.split(',')[1] || '';
      currentParts.push({ inlineData: { mimeType: this._pendingAttachment.mime, data: base64 } });
    }
    const contents = [...priorTurns, { role:'user', parts: currentParts }];

    try {
      const response = await callGemini({ contents, model: Config.geminiModel });
      if (!response.ok) {
        const errBody = await response.text();
        console.error('AI chat error:', response.status, errBody);
        const e = new Error(`API error ${response.status} — ${errBody.slice(0,200)}`);
        e._status = response.status;
        throw e;
      }
      const data = await response.json();
      const replyText = (data.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n') || '(No response text returned.)';
      Store.recordPDFUse(uid);
      s.messages.push({ role:'model', text: replyText, ts: Date.now() });
      s.updatedAt = Date.now();
      if (s.messages.length <= 2) s.title = (userMsg.text || 'New conversation').slice(0,60);
      this._pendingAttachment = null;
      this._renderAttachmentChip();
      this._persist();
      this._renderMessages();
      this._renderUsageBadge();
    } catch (err) {
      console.error('AI chat request error:', err);
      document.getElementById('aichat-typing')?.remove();
      s.messages.push({ role:'model', text: AIErrors.explain(err), ts: Date.now(), isError:true });
      this._persist();
      this._renderMessages();
    } finally {
      this._busy = false;
      document.getElementById('aichat-send-btn')?.removeAttribute('disabled');
      this._renderQuickStart();
    }
  },

  /* ── Persistence ──
     Writes the FULL session list back to Supabase, first: (1)
     capping to the most recent Config.aiMaxSessions sessions, then
     (2), if the resulting doc would still exceed
     Config.aiMaxSessionDocBytes, stripping image attachment blobs
     from the OLDEST messages first (replacing them with a small
     "removed to save space" marker, text stays intact) until it fits.
     This is what "capped size" persistence actually means in
     practice — nothing is silently dropped without a marker, and
     recent attachments are always the last to go. */
  _persist() {
    const sessions = this._sessions.slice(0, Config.aiMaxSessions);
    /* String .length is UTF-16 code units, not exact UTF-8 bytes — but
       it's a safe over-estimate for ASCII-heavy JSON + base64 (both
       single-code-unit-per-char), which is what this doc is made of,
       so it's a fine proxy for a soft cap rather than a hard limit. */
    let size = JSON.stringify(sessions).length;
    if (size > Config.aiMaxSessionDocBytes) {
      /* Oldest sessions sit at the END of this newest-first array, and
         within a session, its earliest messages come first — strip
         attachment payloads starting there, so whatever's newest is
         always the last thing to lose its attachment. Message TEXT is
         never touched, only the attachment blob/excerpt. */
      outer: for (let si = sessions.length - 1; si >= 0; si--) {
        const msgs = sessions[si].messages || [];
        for (let mi = 0; mi < msgs.length; mi++) {
          const a = msgs[mi].attachment;
          if (a && !a.removed && (a.dataUrl || a.text)) {
            delete a.dataUrl; delete a.text; delete a.mime;
            a.removed = true;
            size = JSON.stringify(sessions).length;
            if (size <= Config.aiMaxSessionDocBytes) break outer;
          }
        }
      }
    }
    Store.setAiSessions(this._uid(), sessions);
  },
};
