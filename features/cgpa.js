/* ═══════════════════════════════════════════════════════
   LAZY MODULE — CGPA calculator — loaded the first time a student opens it.
   Loaded with the app by a normal <script> tag in index.html.
   Nothing here runs until the file is requested.
═══════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════
   12. CGPA CALCULATOR
═══════════════════════════════════════════════════════ */
const CGPACalc = {
  courses:[],
  activeSem:'first',
  gradePoints:{'A':5,'B':4,'C':3,'D':2,'E':1,'F':0},
  classify(cgpa){
    if(cgpa>=4.50) return{cl:'First Class',color:'#00D68F'};
    if(cgpa>=3.50) return{cl:'Second Class Upper',color:'#FFB703'};
    if(cgpa>=2.40) return{cl:'Second Class Lower',color:'#F97316'};
    if(cgpa>=1.50) return{cl:'Third Class',color:'#E63946'};
    if(cgpa>=1.00) return{cl:'Pass',color:'#64748B'};
    return{cl:'Fail',color:'#FF4757'};
  },
  open(){ this.activeSem='first'; this._renderCourseRows(); Router.go('s-cgpa'); },
  _uid(){ return App.state.user?(App.state.user.code||App.state.user.username||'anon'):'anon'; },
  _key(sem){ return `oou_cgpa_${sem}_${this._uid()}`; },

  /* Switching tabs autosaves whatever's on screen first — so flipping
     to check the other semester never silently discards unsaved edits
     the way a plain tab-switch would. */
  switchSemester(sem){
    if (sem === this.activeSem) return;
    this._persist();
    this.activeSem = sem;
    document.getElementById('cgpa-tab-first')?.classList.toggle('active', sem==='first');
    document.getElementById('cgpa-tab-second')?.classList.toggle('active', sem==='second');
    const titleEl = document.getElementById('cgpa-sem-title');
    if (titleEl) titleEl.textContent = `📊 ${sem==='first'?'First':'Second'} Semester GPA`;
    this._renderCourseRows();
  },
  _renderCourseRows(){
    const saved=Store._ls(this._key(this.activeSem))||[];
    this.courses=saved.length?saved:Array(5).fill(null).map(()=>({name:'',unit:3,grade:'',gp:0}));
    this._buildRows();
    this._recalc();
  },
  _buildRows(){
    const tbody=document.getElementById('cgpa-rows'); if(!tbody) return;
    tbody.innerHTML=this.courses.map((c,i)=>`<tr>
      <td><input class="cgpa-inp" placeholder="e.g. ACC102" data-i="${i}" data-f="name" value="${_safe(c.name)}" type="text"></td>
      <td><input class="cgpa-inp unit-inp" type="number" min="1" max="6" data-i="${i}" data-f="unit" value="${c.unit||3}"></td>
      <td><select class="cgpa-sel" data-i="${i}" data-f="grade"><option value="">—</option>${Object.keys(this.gradePoints).map(g=>`<option value="${g}" ${c.grade===g?'selected':''}>${g}</option>`).join('')}</select></td>
      <td class="gp-cell" id="gp-${i}">${c.grade?this.gradePoints[c.grade]*(c.unit||3):'—'}</td>
      <td><button class="cgpa-del-btn" data-i="${i}" type="button">✕</button></td></tr>`).join('');
    tbody.querySelectorAll('.cgpa-inp,.cgpa-sel').forEach(el=>{ el.addEventListener('change',()=>this._onInput(el)); el.addEventListener('input',()=>this._onInput(el)); });
    tbody.querySelectorAll('.cgpa-del-btn').forEach(btn=>{ btn.addEventListener('click',()=>{this.courses.splice(+btn.dataset.i,1);this._buildRows();this._recalc();}); });
  },
  _onInput(el){
    const i=+el.dataset.i; const f=el.dataset.f; if(!this.courses[i]) return;
    this.courses[i][f]=f==='unit'?parseInt(el.value)||1:el.value;
    if(f==='grade'||f==='unit'){const gp=(this.gradePoints[this.courses[i].grade]||0)*(this.courses[i].unit||1);this.courses[i].gp=gp;const cell=document.getElementById('gp-'+i);if(cell) cell.textContent=this.courses[i].grade?gp:'—';}
    this._recalc();
  },
  _recalc(){
    const valid=this.courses.filter(c=>c.grade&&c.unit);
    const totalCU=valid.reduce((s,c)=>s+(c.unit||0),0); const totalQP=valid.reduce((s,c)=>s+(this.gradePoints[c.grade]||0)*(c.unit||0),0);
    const gpa=totalCU?+(totalQP/totalCU).toFixed(2):0; const cls=this.classify(gpa);
    const setEl=(id,v)=>{const e=document.getElementById(id);if(e) e.textContent=v;};
    setEl('cgpa-result-gpa',totalCU?gpa.toFixed(2):'—'); setEl('cgpa-result-class',totalCU?cls.cl:'—');
    setEl('cgpa-total-cu',totalCU); setEl('cgpa-total-qp',totalQP);
    const classEl=document.getElementById('cgpa-result-class'); if(classEl&&totalCU) classEl.style.color=cls.color;
    this._recalcOverall();
  },

  /* Totals for a given semester — reads the IN-MEMORY courses array for
     whichever semester is currently active (so overall updates live as
     you type, not just after Save), and the saved copy for the other
     one. This is what "linked together" means in practice: the Overall
     CGPA box below is always the real combination of both semesters,
     never something the student has to add up themselves. */
  _semTotals(sem){
    const list = sem===this.activeSem ? this.courses : (Store._ls(this._key(sem))||[]);
    const valid=list.filter(c=>c.grade&&c.unit);
    const cu=valid.reduce((s,c)=>s+(c.unit||0),0);
    const qp=valid.reduce((s,c)=>s+(this.gradePoints[c.grade]||0)*(c.unit||0),0);
    return {cu,qp};
  },
  _recalcOverall(){
    const f=this._semTotals('first'), s=this._semTotals('second');
    const totalCU=f.cu+s.cu, totalQP=f.qp+s.qp;
    const overall=totalCU?+(totalQP/totalCU).toFixed(2):0;
    const cls=this.classify(overall);
    const setEl=(id,v)=>{const e=document.getElementById(id);if(e) e.textContent=v;};
    setEl('cgpa-overall-gpa', totalCU?overall.toFixed(2):'—');
    setEl('cgpa-overall-class', totalCU?cls.cl:'—');
    const classEl=document.getElementById('cgpa-overall-class'); if(classEl&&totalCU) classEl.style.color=cls.color;
    return {totalCU,totalQP,overall};
  },
  /* Silent save (no toast) — used internally when switching tabs so
     unsaved edits on the semester you're leaving aren't lost. */
  _persist(){ Store._ls(this._key(this.activeSem), this.courses); },

  addRow(){ this.courses.push({name:'',unit:3,grade:'',gp:0}); this._buildRows(); this._recalc(); },
  save(){
    this._persist();
    showToast(`✓ ${this.activeSem==='first'?'First':'Second'} Semester GPA saved!`);
    this._recalcOverall();
  },
  openPredictor(){
    /* Fix #12 — correct toggle for panel */
    const el=document.getElementById('cgpa-predictor-panel'); if(!el) return;
    const isHidden=el.style.display===''||el.style.display==='none';
    el.style.display=isHidden?'block':'none';
    if (isHidden) this._fillPredictorAutoFields();
  },
  /* Pulls real numbers from both saved semesters instead of asking the
     student to type in a CGPA and credit count they're often just
     guessing at. */
  _fillPredictorAutoFields(){
    const {totalCU, overall} = this._recalcOverall();
    const cEl=document.getElementById('pred-current-cgpa-display');
    const dEl=document.getElementById('pred-credits-done-display');
    if (cEl) cEl.textContent = totalCU ? overall.toFixed(2) : 'No saved semesters yet';
    if (dEl) dEl.textContent = totalCU || 0;
    this._autoCGPA = overall; this._autoCU = totalCU;
  },
  solvePredictor(){
    const currentCGPA=this._autoCGPA||0;
    const creditsDone=this._autoCU||0;
    const targetClass=document.getElementById('pred-target-class')?.value||'3.50';
    const creditLeft=parseInt(document.getElementById('pred-credits-left')?.value||0);
    const out=document.getElementById('pred-result'); if(!out) return;
    if(!creditsDone){out.innerHTML='<p style="color:var(--orange);font-size:0.8125rem;padding:10px 0">Save at least one semester\'s GPA above first — the predictor needs real data to work from, not a guess.</p>';return;}
    if(!creditLeft){out.innerHTML='<p style="color:var(--orange);font-size:0.8125rem;padding:10px 0">Enter how many credit units you still have left to do.</p>';return;}
    const targetCGPA=parseFloat(targetClass);
    const totalCU=creditsDone+creditLeft;
    const currentQP=currentCGPA*creditsDone;
    const requiredQP=targetCGPA*totalCU;
    const neededQP=requiredQP-currentQP;
    const neededGPA=neededQP/creditLeft;
    const cls=this.classify(targetCGPA);
    const currentCls=this.classify(currentCGPA);

    /* Always give a result — never show "impossible" */
    let gradeNeed='', honestNote='', resultColor=cls.color;

    if(neededGPA<=0){
      /* Already secured target */
      gradeNeed='Any grade — you have already secured this class!';
      honestNote='Keep attending classes and avoid academic misconduct.';
      resultColor='#00D68F';
    } else if(neededGPA<=1.0){
      gradeNeed='E or above (40%+) in every course';
      honestNote='Very comfortable position. Keep attending classes.';
    } else if(neededGPA<=2.0){
      gradeNeed='D or above (45%+) in every course';
      honestNote='Manageable. Consistent attendance and basic revision will do.';
    } else if(neededGPA<=3.0){
      gradeNeed='C or above (50%+) in every course';
      honestNote='Achievable with steady studying. Focus on weak courses first.';
    } else if(neededGPA<=4.0){
      gradeNeed='B or above (60%+) in every course';
      honestNote='Challenging but very doable. Increase study hours now.';
    } else if(neededGPA<=5.0){
      gradeNeed='A (70%+) in every remaining course';
      honestNote='Requires top performance. Start exam prep immediately.';
    } else {
      /* Mathematically over 5.0 — give honest but constructive output */
      gradeNeed='A in every remaining course (maximum effort required)';
      honestNote=`Your current CGPA of ${currentCGPA.toFixed(2)} (${currentCls.cl}) means the gap is very large. Even with all A grades you may not reach ${cls.cl}. However, maximising your scores will get you as close as possible. Aim for ${cls.cl === 'First Class' ? 'Second Class Upper' : cls.cl} as your realistic target.`;
      resultColor='#FFA502';
    }

    out.innerHTML=`<div class="pred-result-card">
      <div class="pred-target-lbl">Target: <strong style="color:${resultColor}">${cls.cl}</strong> &nbsp;|&nbsp; Current: <strong style="color:${currentCls.color}">${currentCGPA>0?currentCls.cl:'Not set'}</strong></div>
      <div class="pred-needed" style="margin-top:10px">You need: <strong style="color:${resultColor}">${gradeNeed}</strong></div>
      <div style="font-size:0.75rem;color:var(--text-300);margin-top:6px">Required GP average: <strong style="color:var(--gold-400)">${Math.min(neededGPA,5).toFixed(2)}/unit</strong> over ${creditLeft} remaining credits</div>
      ${honestNote?`<div class="pred-honest-note">💡 ${honestNote}</div>`:''}
    </div>`;
  },
};

/* ═══════════════════════════════════════════════════════
   12.4 AI CALL — straight to Google Gemini (see ai-client.js and
   ai-config.js). No proxy/middle-man any more.
═══════════════════════════════════════════════════════ */
function callGemini(payload) { return GeminiClient.call(payload, 'student'); }
