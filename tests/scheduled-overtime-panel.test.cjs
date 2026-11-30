const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
function load(f,imports={}){const r=ts.transpileModule(read(f),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.deepEqual(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);const m={exports:{}};new Function('require','module','exports',r.outputText)(k=>{assert.ok(Object.hasOwn(imports,k),k);return imports[k];},m,m.exports);return m.exports;}
const view=load('modules/attendance/scheduled-overtime-view.ts');
const scope={periodId:'p',employeeUserId:'u',workDate:'2026-11-28'};
const nextDay='2026-11-29';
const key='a'.repeat(64);
function fixture(s=scope){return {previewOnly:true,scope:s,periodStatus:'OPEN',revision:7,canDecide:true,row:{workDate:s.workDate,status:'PENDING',evidence:{schemaVersion:1,scope:s,evidenceKey:key,candidateMilliseconds:3600000,compensatedMilliseconds:1800000,excludedMilliseconds:0,maxApprovalMinutes:60}},decision:null,decisionState:'UNDECIDED'};}
function recorded(stale=false){const x=fixture();x.canDecide=false;x.decisionState=stale?'STALE':'RECORDED';x.decision={...scope,workDate:scope.workDate+'T00:00:00.000Z',schemaVersion:1,evidenceKey:stale?'b'.repeat(64):key,reviewerUserId:'hr',status:'PARTIALLY_APPROVED',candidateMilliseconds:3600000,compensatedMilliseconds:1800000,excludedMilliseconds:0,approvedMinutes:30,rejectedMilliseconds:1800000,decidedAt:'2026-11-29T09:00:00Z',reason:'reason'};return x;}
const parse=x=>view.parseOvertimeView(x,scope);
test('client validates server scope, exact capacity, decision conservation and stale evidence',()=>{
  assert.equal(parse(fixture()).evidence.maxApprovalMinutes,60);assert.equal(parse(recorded()).decision.approvedMinutes,30);assert.equal(parse(recorded(true)).decisionState,'STALE');
  for(const change of [x=>x.scope={...scope,employeeUserId:'wrong'},x=>x.row.workDate=nextDay,x=>x.row.evidence.maxApprovalMinutes++,x=>x.row.evidence.scope={...scope,periodId:'other'},x=>x.revision=0,x=>x.periodStatus='CLOSED',x=>x.row.evidence.evidenceKey='wrong',x=>delete x.canDecide]){const x=fixture();change(x);assert.throws(()=>parse(x));}
  for(const change of [x=>x.decision.approvedMinutes++,x=>x.decision.workDate=nextDay+'T00:00:00.000Z',x=>x.decision.reviewerUserId='u',x=>x.decision.evidenceKey='b'.repeat(64),x=>x.canDecide=true]){const x=recorded();change(x);assert.throws(()=>parse(x));}
});
test('payload contains only authoritative scope, revision, key and valid decision input',()=>{
 const v=parse(fixture());assert.deepEqual(view.makeOvertimeRequest(v,'APPROVE','30',' reason '),{...scope,revision:7,evidenceKey:key,action:'APPROVE',approvedMinutes:30,reason:'reason'});assert.equal(view.makeOvertimeRequest(v,'REJECT','60','reason').approvedMinutes,0);
 for(const minutes of ['','-1','0','1.5','61','1e1'])assert.throws(()=>view.makeOvertimeRequest(v,'APPROVE',minutes,'reason'));
 assert.throws(()=>view.makeOvertimeRequest(v,'APPROVE','1','bad'));assert.throws(()=>view.makeOvertimeRequest(parse(recorded()),'REJECT','0','reason'));
});
const jsx=(type,props,key)=>({type,props:props??{},key});
let state=[],refs=[],cursor=0,refCursor=0,cleanup,saved=0;
const react={useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return[state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},useRef(initial){const i=refCursor++;return refs[i]??(refs[i]={current:initial});},useEffect(fn){if(!cleanup)cleanup=fn();}};
const ui=load('components/attendance/scheduled-overtime-panel.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@/modules/attendance/scheduled-overtime-view':view,'@/modules/attendance/deficit-preview-view':load('modules/attendance/deficit-preview-view.ts',{'./worktime-calendar-view':load('modules/attendance/worktime-calendar-view.ts'),'./special-overtime-view':load('modules/attendance/special-overtime-view.ts'),'./monthly-final-candidate-view':load('modules/attendance/monthly-final-candidate-view.ts')})});
const walk=(n,p)=>Array.isArray(n)?n.flatMap(x=>walk(x,p)):!n||typeof n!=='object'||!n.props?[]:[...(p(n)?[n]:[]),...walk(n.props.children,p)];
const text=n=>Array.isArray(n)?n.map(text).join(' '):n&&typeof n==='object'?text(n.props?.children):typeof n==='string'||typeof n==='number'?String(n):'';
const preview={periodStatus:'OPEN',rows:[{workDate:scope.workDate,detail:{compensation:{remainingCandidateOvertime:3600000}}},{workDate:nextDay,detail:null}]};
function render(){cursor=refCursor=0;return ui.ScheduledOvertimePanel({...scope,preview,onDecisionSaved:()=>saved++});}
function reset(){cleanup?.();state=[];refs=[];cleanup=undefined;saved=0;}
const selectDay=(d=scope.workDate)=>walk(render(),n=>n.type==='select')[0].props.onChange({target:{value:d}});
const flush=()=>new Promise(r=>setImmediate(r));
const response=(body,ok=true)=>({ok,json:async()=>body});
test('day selection loads one authorized GET; stale aborted response cannot populate decision form',async()=>{
 reset();const old=global.fetch,calls=[];global.fetch=(url,opts)=>new Promise(resolve=>calls.push({url,opts,resolve}));
 try{selectDay();selectDay(nextDay);assert.equal(calls[0].opts.signal.aborted,true);assert.match(calls[1].url,/workDate=2026-11-29/);assert.equal(calls[1].opts.method,undefined);const x=fixture({...scope,workDate:nextDay});x.canDecide=false;x.row.status='NOT_ELAPSED';x.row.evidence=null;calls[1].resolve(response(x));await flush();calls[0].resolve(response(fixture()));await flush();assert.equal(state[1].scope.workDate,nextDay);assert.equal(walk(render(),n=>n.type==='form').length,0);cleanup();assert.equal(calls[1].opts.signal.aborted,true);}finally{global.fetch=old;reset();}
});
test('only authorized server canDecide yields form; recorded, stale, closed and denied are read-only',async()=>{
 for(const value of [recorded(),recorded(true),{...fixture(),periodStatus:'CLOSED',canDecide:false},null]){reset();const old=global.fetch;global.fetch=async()=>value?response(value):response({error:'denied'},false);try{selectDay();await flush();assert.equal(walk(render(),n=>n.type==='form').length,0);if(value?.decisionState==='STALE')assert.match(text(ui.OvertimeDecisionDetails({view:parse(value)})),/تصمیم تاریخی/);if(!value)assert.match(text(render()),/denied/);}finally{global.fetch=old;reset();}}
});
test('actual submit posts exact partial decision once, refresh callback only on success',async()=>{
 reset();const old=global.fetch,calls=[];let finish;global.fetch=async(url,opts)=>{calls.push({url,opts});if(opts.method==='POST')return new Promise(r=>finish=r);return response(fixture());};
 try{selectDay();await flush();let tree=render();walk(tree,n=>n.type==='input')[0].props.onChange({target:{value:'30'}});walk(tree,n=>n.type==='textarea')[0].props.onChange({target:{value:'reason'}});tree=render();const form=walk(tree,n=>n.type==='form')[0];const pending=form.props.onSubmit({preventDefault(){}});await form.props.onSubmit({preventDefault(){}});assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[1].opts.body),{...scope,revision:7,evidenceKey:key,action:'APPROVE',approvedMinutes:30,reason:'reason'});finish(response({payrollIntegrated:false,revision:8}));await pending;assert.equal(saved,1);assert.equal(walk(render(),n=>n.type==='form').length,0);}finally{global.fetch=old;reset();}
});
test('failed write clears old evidence, no auto retry or success callback',async()=>{
 reset();const old=global.fetch;let posts=0;global.fetch=async(_,opts)=>opts.method==='POST'?(posts++,response({error:'stale'},false)):response(fixture());
 try{selectDay();await flush();walk(render(),n=>n.type==='textarea')[0].props.onChange({target:{value:'reason'}});await walk(render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});assert.equal(posts,1);assert.equal(saved,0);assert.equal(walk(render(),n=>n.type==='form').length,0);assert.match(text(render()),/stale/);}finally{global.fetch=old;reset();}
});
test('monthly page mounts panel within selected employee preview, refreshes period after save, no new navigation or endpoints',()=>{assert.match(read('components/attendance/monthly-deficit-preview.tsx'),/<ScheduledOvertimePanel key=\{`\$\{periodId\}:\$\{selected.userId\}`\}/);assert.match(read('app/(erp)/hr/attendance/monthly/page.tsx'),/onDecisionSaved=\{\(\) => \{ setOvertimeNotice.*setReload/);});

test('stale decision replacement is explicit and recorded or wrong-scope replacement is refused',()=>{const x=recorded(true);x.decision.id='prior';x.canDecide=true;const v=parse(x);assert.equal(view.makeOvertimeRequest(v,'APPROVE','30','reason').previousDecisionId,'prior');x.decision.periodId='other';assert.throws(()=>parse(x));});

test('zero capacity can only submit a rejection of explicit stale history',()=>{
 const x=recorded(true);x.decision.id='prior';x.canDecide=true;x.row.status='ZERO_CAPACITY';x.row.evidence.candidateMilliseconds=0;x.row.evidence.maxApprovalMinutes=0;
 const v=parse(x);assert.equal(view.makeOvertimeRequest(v,'REJECT','0','reason').previousDecisionId,'prior');assert.throws(()=>view.makeOvertimeRequest(v,'APPROVE','1','reason'));
 x.decisionState='UNDECIDED';x.decision=null;assert.throws(()=>parse(x));
});
