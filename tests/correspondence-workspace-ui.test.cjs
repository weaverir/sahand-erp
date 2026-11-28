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
let state, index;
const react={useState(initial){const i=index++;return [Object.hasOwn(state,i)?state[i]:initial,()=>{}];},useCallback:fn=>fn,useEffect:()=>{},useRef:()=>({current:null})};
const page=load('app/(erp)/correspondence/page.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'@/modules/correspondence/workspace-view':view,'@/components/office-links/record-links':{default:'OfficeRecordLinks'},'@/components/correspondence/parallel-referrals':{ParallelReferralList:'ParallelReferralList',ParallelReferralForm:'ParallelReferralForm'},'lucide-react':new Proxy({}, {get:(_,key)=>String(key)})}).default;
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
