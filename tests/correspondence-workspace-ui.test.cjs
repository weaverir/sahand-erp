const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function load(file, imports = {}) {
  const result = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true });
  assert.deepEqual(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const m = { exports: {} };
  new Function('require','module','exports',result.outputText)(key => { assert.ok(Object.hasOwn(imports,key),key); return imports[key]; },m,m.exports);
  return m.exports;
}
const view = load('modules/correspondence/workspace-view.ts');
const assignments = [{id:'a',organizationUnit:{name:'فروش'}},{id:'b',organizationUnit:{name:'انبار'}}];
const ref = (targetAssignmentId,status,deadlineState='NONE') => ({id:`r-${targetAssignmentId}`,targetAssignmentId,targetUserId:'target',status,deadlineState});
const row = (id, patch={}) => ({id,subject:'پيگيري كالا',priority:'NORMAL',status:'PENDING',senderAssignmentId:'foreign',currentReviewerAssignmentId:'foreign',version:3,createdAt:'2026-11-25T12:00:00Z',referrals:[],...patch});
const rows = [row('review',{currentReviewerAssignmentId:'a'}),row('sent',{senderAssignmentId:'a',priority:'URGENT'}),row('overdue',{referrals:[ref('b','PENDING','OVERDUE')]}),row('foreign',{referrals:[ref('foreign','PENDING','OVERDUE')]}),row('archive',{status:'CLOSED',referrals:[ref('a','INFORMATIONAL')]}),row('reject',{status:'REJECTED'}),row('wait',{currentReviewerAssignmentId:'a',referrals:[ref('foreign','PENDING')]})];
const get = (tab,patch={}) => view.mailboxView(rows,assignments,tab,{...view.emptyMailFilters,...patch});
test('folders count authorized rows without claiming company totals or adding duplicates',()=>{
  assert.deepEqual(get('all').counts,{inbox:4,sent:1,referrals:3,archive:2,all:7});
  assert.deepEqual(get('all').summary,{pending:5,closed:1,rejected:1,other:0,overdue:1});
});
test('archive is a non-mutating view of both terminal states',()=>{const copy=structuredClone(rows);assert.deepEqual(get('archive').rows.map(x=>x.id),['archive','reject']);assert.deepEqual(rows,copy);});
test('filters intersect, normalize Persian variants, and use only personal assignments for unit',()=>{
  assert.deepEqual(get('all',{query:'پیگیری کالا',unit:'انبار',deadline:'OVERDUE'}).rows.map(x=>x.id),['overdue']);
  assert.deepEqual(get('sent',{priority:'URGENT'}).rows.map(x=>x.id),['sent']);
  assert.equal(get('sent',{status:'CLOSED'}).rows.length,0);
  assert.equal(get('all',{unit:'foreign'}).rows.length,0);
});
test('foreign overdue and answered or informational referrals cannot inflate my action count',()=>{
  const ids=new Set(['a']);
  assert.equal(view.letterFlags(row('f',{referrals:[ref('foreign','PENDING','OVERDUE')]}),ids).overdue,false);
  for(const status of ['REPLIED','INFORMATIONAL']) assert.equal(view.letterFlags(row('f',{referrals:[ref('a',status,'OVERDUE')]}),ids).overdue,false);
});
test('only active current reviewer with no pending referrals gets decision controls',()=>{
  const ids=new Set(['a']);
  assert.equal(view.letterFlags(rows[0],ids).canDecide,true);
  assert.equal(view.letterFlags(rows[6],ids).canDecide,false);
  assert.equal(view.letterFlags(rows[1],ids).canDecide,false);
  assert.equal(view.letterFlags(row('terminal',{status:'CLOSED',currentReviewerAssignmentId:'a'}),ids).canDecide,false);
  assert.equal(view.letterFlags(row('info',{currentReviewerAssignmentId:'a',referrals:[ref('foreign','INFORMATIONAL')]}),ids).canDecide,true);
});
test('empty data and unknown status remain distinct',()=>{
  assert.equal(view.mailboxView([],assignments,'all',view.emptyMailFilters).summary.other,0);
  assert.equal(view.mailboxView([row('u',{status:'OTHER'})],assignments,'all',view.emptyMailFilters).summary.other,1);
});
const jsx=(type,props,key)=>({type,props:props??{},key});
let state, index, writes, effects;
const react={useState(initial){const i=index++;return [Object.hasOwn(state,i)?state[i]:initial,value=>writes?.push([i,value])];},useCallback:fn=>fn,useEffect:fn=>effects?.push(fn),useRef:()=>({current:null})};
const page=load('app/(erp)/correspondence/page.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@/modules/correspondence/workspace-view':view,'@/components/correspondence/workflow-template-link':{WorkflowTemplateLink:'WorkflowTemplateLink'},'@/components/correspondence/revision-panel':{RevisionPanel:'RevisionPanel',RevisionSnapshot:'RevisionSnapshot'},'@/components/office-links/record-links':{default:'OfficeRecordLinks'},'@/components/correspondence/parallel-referrals':{ParallelReferralList:'ParallelReferralList',ParallelReferralForm:'ParallelReferralForm'},'lucide-react':new Proxy({}, {get:(_,key)=>String(key)})}).default;
function walk(n,pred){if(Array.isArray(n))return n.flatMap(x=>walk(x,pred));if(!n||typeof n!=='object'||!n.props)return [];return [...(pred(n)?[n]:[]),...walk(n.props.children,pred)];}
function content(n){if(Array.isArray(n))return n.map(content).join(' ');if(n&&typeof n==='object')return content(n.props?.children);return typeof n==='string'||typeof n==='number'?String(n):'';}
function render(patch={}){index=0;state={0:assignments,1:rows,8:'all',10:true,...patch};return page();}
const detail=(letter,version=letter.version)=>({...letter,version,body:'متن اصلی',actions:[{id:'action',action:'SENT',createdAt:letter.createdAt,note:'تاریخچه'}]});
test('actual JSX contains three-pane navigation, local filters, real chart and theme variables',()=>{
  const tree=render();assert.match(content(tree),/پوشه‌های کارتابل/);assert.match(content(tree),/حداکثر ۱۰۰ نامه/);
  assert.equal(walk(tree,n=>n.props['aria-label']==='فهرست مکاتبات').length,1);
  assert.equal(walk(tree,n=>n.props['aria-label']==='جزئیات نامه').length,1);
  assert.equal(walk(tree,n=>n.props.style?.width==='71.42857142857143%').length,1);
  assert.match(tree.props.className,/var\(--text\)/);
});
test('loading and error never render fake zero metrics',()=>{
  for(const tree of [render({10:false}),render({10:false,6:'خطا'})])assert.equal(walk(tree,n=>n.props['aria-label']==='توزیع وضعیت نامه‌های قابل مشاهده').length,0);
});
test('detail uses same referral component, current version and coordinator controls',()=>{
  const tree=render({13:detail(rows[0])});assert.match(content(tree),/پاراف چندگیرنده‌ای/);
  assert.equal(typeof walk(tree,n=>n.type==='ParallelReferralList')[0].props.onReply,'function');
  assert.match(content(tree),/پاسخ نهایی و خاتمه/);
});
test('stale detail and open branches never advertise final action',()=>{
  for(const tree of [render({13:detail(rows[0],4)}),render({13:detail(rows[6])})])assert.doesNotMatch(content(tree),/پاسخ نهایی و خاتمه/);
  assert.equal(walk(render({13:detail(rows[0],4)}),n=>n.type==='ParallelReferralList')[0].props.onReply,undefined);
});
test('timeline preserves original history and response form is not remounted when toggling view',()=>{
  const tree=render({13:detail(rows[0]),12:'history'});assert.match(content(tree),/تاریخچه/);assert.equal(walk(tree,n=>n.type==='ParallelReferralList').length,1);
});
test('compose preserves original required fields, direct-manager send and enlarged safe print logo',()=>{
  const tree=render({14:true});assert.match(content(tree),/ارسال به مدیر مستقیم/);assert.equal(walk(tree,n=>n.props.role==='dialog').length,1);
  const source=read('app/(erp)/correspondence/page.tsx');assert.match(source,/width: 120px; height: 90px/);assert.match(source,/escapeHtml\(letter\.body\)/);assert.match(source,/expectedVersion: letter\.version/);assert.match(source,/targetAssignmentId: target/);
});
test('actual response handler sends unchanged branch contract with exact selected version',async()=>{
  const letter=rows[2];const tree=render({13:detail(letter)});const reply=walk(tree,n=>n.type==='ParallelReferralList')[0].props.onReply;
  const calls=[];const original=global.fetch;
  global.fetch=async (url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({data:url.endsWith('/assignments')?assignments:url==='/api/correspondence'?rows:detail(letter)})};};
  try{assert.equal(await reply('r-b','در حال بررسی','INTERIM_REPLY'),true);assert.equal(calls[0].url,'/api/correspondence/overdue/referrals');assert.deepEqual(JSON.parse(calls[0].options.body),{kind:'INTERIM_REPLY',expectedVersion:3,referralId:'r-b',note:'در حال بررسی'});assert.equal(calls[0].options.method,'POST');}finally{global.fetch=original;}
});
test('failed branch response is not treated as success and does not reload on nonconflict failure',async()=>{
  const tree=render({13:detail(rows[2])});const reply=walk(tree,n=>n.type==='ParallelReferralList')[0].props.onReply;
  const calls=[];const original=global.fetch;global.fetch=async url=>{calls.push(url);return {ok:false,status:403,json:async()=>({error:'denied'})};};
  try{assert.equal(await reply('r-b','پاسخ','REPLY'),false);assert.equal(calls.length,1);}finally{global.fetch=original;}
});

test('new return modes render separate reply and close controls; returning hides forward and new branches',()=>{
  const base={...rows[0],returnMode:'CHAIN',returnStarted:false,responseDeliveredAt:null};
  const renderLetter=(l)=>render({1:[l],13:detail(l)});
  let tree=renderLetter(base);assert.match(content(tree),/ثبت و بازگشت پاسخ/);assert.doesNotMatch(content(tree),/پاسخ نهایی و خاتمه|مختومه کردن نامه/);
  tree=renderLetter({...base,returnStarted:true});assert.match(content(tree),/ثبت و بازگشت پاسخ/);assert.doesNotMatch(content(tree),/پاراف چندگیرنده‌ای|تأیید و ارجاع به مافوق|رد نامه/);
  tree=renderLetter({...base,returnStarted:true,responseDeliveredAt:'2026-11-28T12:00:00Z'});assert.match(content(tree),/مختومه کردن نامه/);assert.doesNotMatch(content(tree),/ثبت و بازگشت پاسخ|پاراف چندگیرنده‌ای/);
  tree=renderLetter({...base,status:'CLOSED',returnStarted:true,responseDeliveredAt:'2026-11-28T12:00:00Z'});assert.doesNotMatch(content(tree),/در انتظار اختتام|مختومه کردن نامه/);
});
test('compose defaults to direct return with three visible options',()=>{const tree=render({14:true});assert.match(content(tree),/مستقیم به فرستنده \(پیش‌فرض\)/);assert.match(content(tree),/مرحله‌به‌مرحله از مسیر واقعی/);assert.match(content(tree),/انتخاب از افراد مسیر قبلی/);assert.equal(walk(tree,n=>n.type==='select'&&n.props.value==='DIRECT').length,1);});


test('nested delegation controls are available only before return or final response on a current snapshot',()=>{
  const base={...rows[0],returnMode:'DIRECT',returnStarted:false,responseDeliveredAt:null};
  const getProps=(letter,version=letter.version)=>walk(render({1:[letter],13:detail(letter,version)}),n=>n.type==='ParallelReferralList')[0].props;
  const active=getProps(base);
  assert.equal(typeof active.loadNestedTargets,'function');
  assert.equal(typeof active.onDelegate,'function');
  for(const props of [getProps({...base,returnStarted:true}),getProps({...base,responseDeliveredAt:'2026-11-28T12:00:00Z'}),getProps({...base,status:'CLOSED'}),getProps(base,base.version+1)]){
    assert.equal(props.loadNestedTargets,undefined);
    assert.equal(props.onDelegate,undefined);
  }
});

test('revision pauses reviewer actions and assigns sender inbox only; UI mounts resubmission for exact sender',()=>{
 const base={...rows[0],senderAssignmentId:'b',currentReviewerAssignmentId:'a',returnMode:'DIRECT',revisionPending:true};
 assert.equal(view.letterFlags(base,new Set(['a'])).canDecide,false);
 assert.equal(view.letterFlags(base,new Set(['a'])).inbox,false);
 assert.equal(view.letterFlags(base,new Set(['b'])).myRevision,true);
 const tree=render({1:[base],13:detail(base)});const panels=walk(tree,n=>n.type==='RevisionPanel');assert.equal(panels.length,1);assert.equal(panels[0].props.assignmentId,'b');assert.equal(panels[0].props.submitting,true);
 assert.equal(walk(tree,n=>n.type==='ParallelReferralList')[0].props.onDelegate,undefined);assert.doesNotMatch(content(tree),/ثبت و بازگشت پاسخ|پاراف چندگیرنده‌ای/);
});

test('workflow letter displays stage count, blocks manual actions and early return; completion restores only return',()=>{
 const workflowPlan={name:'گردش آزمایشی',version:1,stages:[{title:'بررسی الزامی اول',action:'REVIEW'},{title:'تأیید الزامی دوم',action:'APPROVAL'}]};
 const base={...rows[0],returnMode:'DIRECT',returnStarted:false,responseDeliveredAt:null,workflowPlan,workflowStep:0,workflowDueAt:'2026-11-29T12:00:00Z'};
 const tree=render({1:[base],13:detail(base)});assert.match(content(tree),/گردش آزمایشی/);assert.match(content(tree),/ثبت نتیجه مرحله الزامی/);assert.match(content(tree),/مهلت مرحله/);assert.doesNotMatch(content(tree),/پاراف چندگیرنده‌ای|ارجاع به گیرنده مجاز|ثبت و بازگشت پاسخ/);assert.equal(walk(tree,n=>n.type==='RevisionPanel').length,1);assert.equal(walk(tree,n=>n.type==='ParallelReferralList')[0].props.onDelegate,undefined);
 const done={...base,workflowStep:2,workflowDueAt:null};const complete=render({1:[done],13:detail(done)});assert.match(content(complete),/ثبت و بازگشت پاسخ/);assert.doesNotMatch(content(complete),/ثبت نتیجه مرحله الزامی|رد گردش|پاراف چندگیرنده‌ای/);
});

test('workflow revision UI only opens for current singleton with no pending branch and pauses all decisions while awaiting sender',()=>{
 const workflowPlan={name:'گردش',version:1,stages:[{title:'بررسی',action:'REVIEW'},{title:'تأیید',action:'APPROVAL'}]};
 const base={...rows[0],returnMode:'DIRECT',returnStarted:false,responseDeliveredAt:null,workflowPlan,workflowStep:0,workflowDueAt:null,referrals:[]};
 const viewOf=(letter)=>render({1:[letter],13:detail(letter)});
 assert.equal(walk(viewOf(base),n=>n.type==='RevisionPanel').length,1);
 for(const change of [{workflowStep:2},{returnStarted:true},{responseDeliveredAt:'2026-11-28T00:00:00Z'},{referrals:[ref('foreign','PENDING','NONE')]},{workflowPlan:{...workflowPlan,stages:[{...workflowPlan.stages[0],parallelRecipients:[{assignmentId:'c'},{assignmentId:'d'}]},workflowPlan.stages[1]]}}])assert.equal(walk(viewOf({...base,...change}),n=>n.type==='RevisionPanel').length,0);
 const revised={...base,workflowPlan:{...workflowPlan,workflowRound:1},referrals:[{...ref("foreign","REPLIED","NONE"),workflowRound:0}]};assert.equal(walk(viewOf(revised),n=>n.type==="RevisionPanel").length,1);assert.equal(walk(viewOf(revised),n=>n.type==="ParallelReferralList")[0].props.activeWorkflowRound,1);
 const paused={...base,senderAssignmentId:'a',currentReviewerAssignmentId:'b',workflowStep:1,revisionPending:true};const tree=viewOf(paused);const panels=walk(tree,n=>n.type==='RevisionPanel');assert.equal(panels.length,1);assert.equal(panels[0].props.submitting,true);assert.match(content(tree),/پس از ارسال مجدد از ابتدا بررسی می‌شود/);assert.doesNotMatch(content(tree),/ثبت نتیجه مرحله الزامی|رد گردش|ثبت و بازگشت پاسخ/);
});

test('actual parallel list displays prior round history separately from current progress and never offers old actions',()=>{
 const policy=load('modules/correspondence/policy.ts');const parallel=load('modules/correspondence/parallel-policy.ts',{'./policy':policy});const component=load('components/correspondence/parallel-referrals.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@/components/jalali-date-picker':{JalaliDatePicker:'JalaliDatePicker'},'@/modules/correspondence/parallel-policy':parallel});
 const row=(id,workflowRound,status)=>({id,workflowRound,targetAssignmentId:'a',targetUserId:'A',targetName:'کاربر',targetUnit:'واحد',note:`note ${id}`,kind:'APPROVAL',priority:'NORMAL',status,dueAt:null,deadlineState:'NONE',response:status==='REPLIED'?`response ${id}`:null,repliedAt:null});
 index=0;state={};const tree=component.ParallelReferralList({referrals:[row('old',0,'REPLIED'),row('new',1,'PENDING')],activeWorkflowRound:1,activeAssignmentIds:['a'],onWorkflowDecision:async()=>true});assert.match(content(tree),/فاقد اعتبار برای متن فعلی/);assert.match(content(tree),/response old/);const progress=walk(tree,n=>n.type==='progress');assert.equal(progress.length,1);assert.equal(progress[0].props.max,1);assert.equal(progress[0].props.value,0);assert.equal(walk(tree,n=>n.type==='textarea').length,1);
 index=0;state={};const stale=component.ParallelReferralList({referrals:[row('old',0,'PENDING')],activeWorkflowRound:1,activeAssignmentIds:['a'],onWorkflowDecision:async()=>true});assert.equal(walk(stale,n=>n.type==='textarea').length,0);assert.equal(walk(stale,n=>n.type==='progress').length,0);
});


const flush = () => new Promise(resolve=>setImmediate(resolve));
test('rapid letter selection ignores late success and failure of superseded requests',async()=>{
  const original=global.fetch;
  for(const lateFailure of [false,true]){
    writes=[];const pending=[];
    global.fetch=(url,options)=>new Promise((resolve,reject)=>pending.push({url,options,resolve,reject}));
    try{
      const tree=render();const list=walk(tree,n=>n.props['aria-label']==='فهرست مکاتبات')[0];
      const buttons=walk(list,n=>n.type==='button'&&typeof n.props['aria-pressed']==='boolean');
      buttons[0].props.onClick();buttons[1].props.onClick();
      assert.equal(pending.length,2);assert.equal(pending[0].options.signal.aborted,true);assert.equal(pending[1].options.signal.aborted,false);
      pending[1].resolve({ok:true,json:async()=>({data:detail(rows[1])})});await flush();
      const after=writes.length;
      if(lateFailure)pending[0].reject(Error('old request failure'));else pending[0].resolve({ok:true,json:async()=>({data:detail(rows[0])})});
      await flush();assert.equal(writes.length,after);assert.equal(writes.filter(([i,v])=>i===13&&v).at(-1)[1].id,rows[1].id);
      assert.deepEqual(writes.filter(([i,v])=>i===15&&v===false),[[15,false]]);
    }finally{global.fetch=original;writes=undefined;}
  }
});
test('letter details fail closed on mismatched identity, and unmount aborts in-flight selection',async()=>{
  const original=global.fetch;writes=[];effects=[];let resolve,signal;
  global.fetch=(_url,options)=>{signal=options.signal;return new Promise(r=>{resolve=r;});};
  try{
    const tree=render();const list=walk(tree,n=>n.props['aria-label']==='فهرست مکاتبات')[0];
    const button=walk(list,n=>n.type==='button'&&typeof n.props['aria-pressed']==='boolean')[0];
    button.props.onClick();resolve({ok:true,json:async()=>({data:detail(rows[1])})});await flush();
    assert.equal(writes.some(([i,v])=>i===13&&v),false);assert.match(writes.filter(([i,v])=>i===6&&v).at(-1)[1],/نامعتبر/);
    button.props.onClick();const cleanup=effects[3]();assert.equal(typeof cleanup,'function');cleanup();assert.equal(signal.aborted,true);
    const after=writes.length;resolve({ok:true,json:async()=>({data:detail(rows[0])})});await flush();assert.equal(writes.length,after);
  }finally{global.fetch=original;writes=undefined;effects=undefined;}
});

const oversightPage=load('app/(erp)/correspondence/oversight/page.tsx',{
  'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
  '@/components/correspondence/workflow-health-panel':{WorkflowHealthPanel:'WorkflowHealthPanel'},
  '@/components/correspondence/workflow-recovery-panel':{WorkflowRecoveryPanel:'WorkflowRecoveryPanel'},
  '@/components/correspondence/revision-panel':{RevisionSnapshot:'RevisionSnapshot'},
  '@/components/office-links/record-links':{default:'OfficeRecordLinks'},
  '@/components/correspondence/parallel-referrals':{ParallelReferralList:'ParallelReferralList'},
  '@/components/jalali-date-picker':{JalaliDatePicker:'JalaliDatePicker'},
  'lucide-react':new Proxy({}, {get:(_,key)=>String(key)})
}).default;
function renderOversight(patch={}){
  index=0;state={4:{filter:{from:'2026-11-01',to:'2026-11-28'},asOf:'2026-11-28T12:00:00Z',total:1,counts:{pending:1,closed:0,rejected:0},metrics:{required:0,pending:0,answered:0,informational:0,rejected:0,cancelled:0,overdue:0,dueSoon:0,timedReplies:0,averageHours:null,onTime:0,late:0,deadlineReplies:0},letters:[{...rows[0],pending:0,overdue:0}],unitStats:[],employeeStats:[],reviewerStops:[]},6:rows[0].id,7:{...detail(rows[0]),workflowPlan:{workflowRound:0}},...patch};
  return oversightPage();
}
test('oversight recovery invalidates old detail immediately and preserves selected letter',()=>{
  writes=[];
  try{
    const tree=renderOversight();const recovery=walk(tree,n=>n.type==='WorkflowRecoveryPanel')[0];assert.equal(recovery.props.letterVersion,3);recovery.props.onChanged();
    assert.deepEqual(writes.slice(0,2),[[7,null],[8,'']]);assert.equal(writes[2][0],3);assert.equal(writes[2][1](4),5);assert.equal(writes.some(([i])=>i===6),false);
    const pending=renderOversight({7:null,3:5});assert.equal(walk(pending,n=>n.type==='WorkflowHealthPanel'||n.type==='WorkflowRecoveryPanel').length,0);
    const next=renderOversight({7:{...detail(rows[0],4),workflowPlan:{workflowRound:0}},3:5});assert.equal(walk(next,n=>n.type==='WorkflowRecoveryPanel')[0].props.letterVersion,4);
  }finally{writes=undefined;}
});
test('oversight detail rejects wrong letter and clears earlier error on valid fresh response',async()=>{
  const original=global.fetch;
  try{
    for(const valid of [false,true]){
      writes=[];effects=[];renderOversight({7:null,8:'old error'});
      global.fetch=async()=>({ok:true,json:async()=>({letter:detail(valid?rows[0]:rows[1])})});
      const cleanup=effects[1]();await flush();cleanup();
      if(valid){assert.equal(writes.find(([i,v])=>i===7&&v)[1].id,rows[0].id);assert.deepEqual(writes.at(-1),[8,'']);}
      else {assert.equal(writes.some(([i,v])=>i===7&&v),false);assert.match(writes.find(([i])=>i===8)[1],/نامعتبر/);}
    }
  }finally{global.fetch=original;writes=undefined;effects=undefined;}
});
