const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function load(file,imports={}) {
  const result=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  const m={exports:{}};new Function('require','module','exports',result.outputText)(key=>{assert.ok(Object.hasOwn(imports,key),key);return imports[key];},m,m.exports);return m.exports;
}
const calendar=load('modules/attendance/worktime-calendar-view.ts');
const view=load('modules/attendance/deficit-preview-view.ts',{'./worktime-calendar-view':calendar,'./special-overtime-view':load('modules/attendance/special-overtime-view.ts'),'./monthly-final-candidate-view':load('modules/attendance/monthly-final-candidate-view.ts')});
const policy=load('modules/attendance/daily-deficit-policy.ts',{'./monthly-work-policy':load('modules/attendance/monthly-work-policy.ts')});
const interval=(start,end)=>({startAt:`2026-11-28T${start}:00+03:30`,endAt:`2026-11-28T${end}:00+03:30`});
const fixture=(employeeUserId='employee01',periodId='period01')=>({employeeUserId,periodId,periodStatus:'OPEN',previewOnly:true,deficitPreview:policy.previewDailyDeficits([
  {workDate:'2026-11-28',required:[interval('07:00','15:00')],attendance:[interval('08:00','14:00')],approvedLeave:[interval('07:00','07:30')]},
  {workDate:'2026-11-27',required:[],attendance:[],approvedLeave:[]},
  {workDate:'2026-11-29',required:[],attendance:[],approvedLeave:[],unresolvedReasons:['تداخل شیفت']},
  {workDate:'2026-11-30',required:[{startAt:'2026-11-30T07:00:00+03:30',endAt:'2026-11-30T15:00:00+03:30'}],attendance:[],approvedLeave:[]},
],new Date('2026-11-29T12:00:00Z'))});
const parse=(data=fixture())=>view.parseDeficitPreview(data,'period01','employee01');
const employees=[{userId:'employee01',fullName:'کارمند اول',personnelCode:'100',employmentStatus:'ACTIVE'},{userId:'employee02',fullName:'کارمند دوم',personnelCode:null,employmentStatus:'FORMER'}];
const directory={rows:employees,pagination:{page:1,pageSize:20,total:2,pages:1}};
test('actual deficit policy response parses and totals only elapsed computed days; exact precision retained',()=>{
  const result=parse();assert.deepEqual(result.rows.map(r=>r.workDate),['2026-11-27','2026-11-28','2026-11-29','2026-11-30']);
  assert.deepEqual(view.summarizeDeficitPreview(result.rows),{calculated:1,noObligation:1,pending:1,review:1,uncovered:5400000,late:1800000,early:3600000,internalGap:0,missedSegment:0,eligibleOutside:0,compensated:0,remainingDeficit:5400000,remainingCandidateOvertime:0,excludedOutside:0});
  assert.equal(view.exactDurationLabel(3661007),'1:01:01.007');assert.equal(view.exactDurationLabel(0),'0:00:00');
});
test('invalid identity, nonpreview, old schema, duplicate date and inconsistent evidence never display as valid',()=>{
  for(const change of [x=>x.employeeUserId='other',x=>x.periodId='other',x=>x.previewOnly=false,x=>x.deficitPreview.schemaVersion=1,x=>delete x.deficitPreview.rows[0].detail.compensation,x=>x.deficitPreview.rows[0].detail.compensation.compensated++,x=>x.deficitPreview.rows[0].detail.compensation.remainingCandidateOvertime++,x=>x.deficitPreview.rows.push(x.deficitPreview.rows[0]),x=>x.deficitPreview.rows[0].detail.milliseconds.late++,x=>x.deficitPreview.rows[0].detail.milliseconds.presence++,x=>x.deficitPreview.rows[0].detail.milliseconds.required=0,x=>x.deficitPreview.rows[0].detail.roundingOnlyMinutes=2,x=>x.deficitPreview.rows[0].workDate='2026-02-31',x=>x.deficitPreview.rows[2].detail=x.deficitPreview.rows[0].detail,x=>x.deficitPreview.asOf='invalid']){const x=fixture();change(x);assert.throws(()=>parse(x));}
});
test('directory validation rejects bad pagination, duplicate IDs and malformed employees',()=>{assert.deepEqual(view.parsePreviewDirectory(directory,1).rows,employees);for(const change of [x=>x.pagination.pages=2,x=>x.pagination.page=2,x=>x.rows[1].userId=x.rows[0].userId,x=>x.rows[0].userId='../bad',x=>x.rows[0].personnelCode=123]){const x=structuredClone(directory);change(x);assert.throws(()=>view.parsePreviewDirectory(x,1));}});
const jsx=(type,props,key)=>({type,props:props??{},key});
const runtime={jsx,jsxs:jsx,Fragment:'Fragment'};
let state=[], refs=[], cursor=0,refCursor=0,cleanup;
const react={useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],v=>{state[i]=typeof v==='function'?v(state[i]):v;}];},useRef(initial){const i=refCursor++;return refs[i]??(refs[i]={current:initial});},useEffect(fn){cleanup=fn();}};
const ui=load('components/attendance/monthly-deficit-preview.tsx',{'react':react,'react/jsx-runtime':runtime,'@/modules/attendance/deficit-preview-view':view,'@/modules/attendance/monthly-final-candidate-view':load('modules/attendance/monthly-final-candidate-view.ts'),'@/components/attendance/scheduled-overtime-panel':{ScheduledOvertimePanel:()=>null},'@/components/attendance/worktime-calendar':{WorktimeCalendarGrid:()=>null},'@/components/attendance/special-overtime-panel':{SpecialOvertimePanel:()=>null}});
const walk=(n,pred)=>Array.isArray(n)?n.flatMap(x=>walk(x,pred)):!n||typeof n!=='object'||!n.props?[]:[...(pred(n)?[n]:[]),...walk(n.props.children,pred)];
const text=n=>Array.isArray(n)?n.map(text).join(' '):n&&typeof n==='object'?text(n.props?.children):typeof n==='string'||typeof n==='number'?String(n):'';
function render(){cursor=refCursor=0;return ui.MonthlyDeficitPreview({periodId:'period01'});}
function reset(){state=[];refs=[];cleanup=undefined;}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('actual JSX distinguishes unknown and pending rows from zero obligation and shows closed period warning',()=>{
  const result=parse();result.periodStatus='CLOSED';const tree=ui.DeficitPreviewResult({preview:result});
  assert.match(text(tree),/گزارش ناقص است/);assert.match(text(tree),/دوره بسته است/);assert.match(text(tree),/تداخل شیفت/);
  const rows=walk(tree,n=>n.type==='tr');assert.equal(rows.length,5);assert.equal(walk(rows[1],n=>n.type==='td'&&text(n)==='—').length,1);assert.equal(walk(rows[3],n=>n.type==='td'&&text(n)==='—').length,14);
  assert.equal(walk(rows[4],n=>n.type==='td'&&text(n)==='—').length,15);
  const empty=ui.DeficitPreviewResult({preview:{...result,rows:result.rows.filter(r=>r.status!=='CALCULATED')}});assert.match(text(empty),/هیچ روز دارای موظفی/);assert.doesNotMatch(text(empty),/مجموع کسری باقی‌مانده \(موقت\)/);
});
test('actual search and preview requests are read-only and discard aborted old employee responses',async()=>{
  reset();const calls=[];const previousFetch=global.fetch;
  global.fetch=(url,options)=>new Promise(resolve=>calls.push({url,options,resolve:body=>resolve({ok:true,json:async()=>body})}));
  try {
    const tree=render();walk(tree,n=>n.type==='form')[0].props.onSubmit({preventDefault(){}});
    assert.match(calls[0].url,/\/preview\/employees\?search=&page=1$/);calls[0].resolve(directory);await flush();
    const buttons=walk(render(),n=>n.type==='button'&&n.props['aria-pressed']!==undefined);assert.equal(buttons.length,2);
    buttons[0].props.onClick();buttons[1].props.onClick();assert.equal(calls[1].options.signal.aborted,true);assert.match(calls[2].url,/periodId=period01&employeeUserId=employee02$/);
    calls[2].resolve(fixture('employee02'));await flush();calls[1].resolve(fixture());await flush();
    assert.equal(state[5].userId,'employee02');assert.ok(state[6]);assert.equal(state[8],'');assert.equal(walk(render(),n=>n.type===ui.DeficitPreviewResult).length,1);
    for(const call of calls){assert.equal(call.options.cache,'no-store');assert.equal(call.options.method,undefined);assert.equal(call.options.body,undefined);}
    cleanup();assert.equal(calls[2].options.signal.aborted,true);
  } finally {global.fetch=previousFetch;}
});
test('failed preview clears old result and displays error rather than zero',async()=>{
  reset();state[2]=view.parsePreviewDirectory(directory,1);state[5]=employees[0];state[6]=parse();const prev=global.fetch;
  global.fetch=async()=>({ok:false,json:async()=>({error:'دسترسی ندارید'})});
  try{walk(render(),n=>n.type==='button'&&n.props['aria-pressed']!==undefined)[1].props.onClick();await flush();const tree=render();assert.equal(walk(tree,n=>n.type===ui.DeficitPreviewResult).length,0);assert.match(text(tree),/دسترسی ندارید/);}finally{global.fetch=prev;}
});
function directoryApi(denied=false,failed=false){const calls=[];const db={employeeProfile:{count:async args=>{calls.push(['count',args]);if(failed)throw Error('db failure');return 2;},findMany:async args=>{calls.push(['find',args]);return employees.map(({fullName,...row})=>({...row,user:{fullName}}));}}};const route=load('app/api/attendance/hr/monthly/preview/employees/route.ts',{'next/server':{NextResponse:{json:(body,opts)=>({body,status:opts.status??200,headers:opts.headers})}},'@/libs/prisma':{prisma:{$transaction:async(fn,options)=>{calls.push(['transaction',options]);return fn(db);}}},'@/modules/auth/auth.middleware':{authorizeGlobalRequest:async(_,key)=>{assert.equal(key,'attendance.attendance.view');if(denied)throw Error('denied');}}});return {calls,route,request:q=>route.GET({nextUrl:new URL('https://erp.test/api?'+q)})};}
test('directory API enforces global permission before reads and validates duplicate, unknown and oversized query',async()=>{const denied=directoryApi(true);assert.equal((await denied.request('page=1')).status,403);assert.deepEqual(denied.calls,[]);const f=directoryApi();for(const q of ['page=0','page=1&page=2','search=a&search=b','employeeUserId=other','page=10000','search='+ 'a'.repeat(101)])assert.equal((await f.request(q)).status,400);assert.deepEqual(f.calls,[]);});
test('directory API projects only minimal employee data, bounded page, repeatable snapshot, private response and no writes',async()=>{const f=directoryApi();const result=await f.request('search=100&page=2');assert.equal(result.status,200);assert.equal(result.headers['Cache-Control'],'private, no-store');assert.deepEqual(result.body.rows,employees);assert.equal(f.calls[0][1].isolationLevel,'RepeatableRead');const args=f.calls[2][1];assert.equal(args.take,20);assert.equal(args.skip,20);assert.deepEqual(args.select,{userId:true,personnelCode:true,employmentStatus:true,user:{select:{fullName:true}}});assert.equal(args.where.OR[1].personnelCode.contains,'100');assert.deepEqual(Object.keys(f.route),['GET']);});
test('directory failure is error, never a successful empty list; monthly page mounts separate preview by period and request key',async()=>{const f=directoryApi(false,true);assert.equal((await f.request('')).status,500);const src=read('app/(erp)/hr/attendance/monthly/page.tsx');assert.match(src,/MonthlyDeficitPreview key=\{`\$\{data\.period\.id\}:\$\{data\.period\.revision\}:\$\{requestKey\}:\$\{calendarEmployee\?\.userId/);assert.match(src,/\/api\/attendance\/hr\/monthly\/status/);});

test('preview displays raw, compensated and residual deficit, never approved overtime',()=>{
  const x=fixture();const day={workDate:'2026-11-28',required:[interval('07:00','15:00')],attendance:[interval('07:30','16:00')],approvedLeave:[],compensationAttendance:[interval('07:30','16:00')]};
  x.deficitPreview=policy.previewDailyDeficits([day],new Date('2026-11-29T12:00:00Z'));
  const parsed=parse(x), summary=view.summarizeDeficitPreview(parsed.rows);
  assert.equal(summary.uncovered,1800000);assert.equal(summary.compensated,1800000);assert.equal(summary.remainingDeficit,0);assert.equal(summary.remainingCandidateOvertime,1800000);
  const rendered=text(ui.DeficitPreviewResult({preview:parsed}));assert.match(rendered,/جبران کسری/);assert.match(rendered,/اضافه‌کاری مازاد قابل بررسی/);assert.match(rendered,/نه تأییدشده/);
});

test('unified extension rejects corrupt totals without hiding existing deficit preview, shows issues and separate night metric',()=>{
 const x=fixture();const b={paidPresence:3600000,netWork:3300000,nightNetWork:1800000,inDutyPresence:0,outsideDutyPresence:3600000,allocatedRegular:0,allocatedOvertime:0,allocatedRejected:0,allocationPending:3600000,allocationUnresolved:0,allocationRemainder:0};
 const asOf=x.deficitPreview.asOf;
 x.unifiedWorkPreview={schemaVersion:1,previewOnly:true,payrollIntegrated:false,asOf,periodElapsed:false,origin:{required:28800000,inShiftPresence:21600000,approvedLeave:1800000,rawDeficit:5400000,compensated:0,remainingDeficit:5400000,calculatedDays:1,noObligationDays:1,unresolvedDays:1,notElapsedDays:1},civil:{REGULAR:{...b},FRIDAY:{...b},OFFICIAL_HOLIDAY:{...b},REST_DAY:{...b}},ordinary:{approved:0,rejected:0,pending:0},specialPending:{FRIDAY:0,OFFICIAL_HOLIDAY:0,REST_DAY:0},calculatedRecords:4,unresolvedRecords:0,notElapsedRecords:0,reviewIssueCount:1,notElapsedIssueCount:0};
 x.reconciliationReview={schemaVersion:1,previewOnly:true,asOf,reviewIssueCount:1,notElapsedIssueCount:0,issues:[{code:'STALE_OVERTIME',workDate:'2026-11-28',recordId:null,civilDate:null,reasons:[]}]};
 const valid=parse(x);assert.ok(valid.unified);const result=text(ui.UnifiedWorkResult({preview:valid}));assert.match(result,/تصمیم اضافه‌کاری نیازمند تطبیق مجدد/);assert.match(result,/نه کارکرد قطعی/);assert.match(result,/شب‌کاری خالص/);
 x.unifiedWorkPreview.civil.REGULAR.nightNetWork=3600001;const invalid=parse(x);assert.equal(invalid.unified,null);assert.equal(invalid.rows.length,4);assert.match(text(ui.UnifiedWorkResult({preview:invalid})),/در دسترس نیست/);
});

const batchContract=load('modules/attendance/monthly-review-batch-contract.ts');
const batchUi=load('components/attendance/monthly-review-batch.tsx',{'react':react,'react/jsx-runtime':runtime,'@/modules/attendance/deficit-preview-view':view,'@/modules/attendance/monthly-review-batch-contract':batchContract});
const batchPage=()=>({periodId:'p',revision:7,periodStatus:'OPEN',reviewOnly:true,payrollIntegrated:false,canClose:false,page:1,pageSize:10,total:3,rows:[{employeeUserId:'a',fullName:'کارمند الف',personnelCode:'1',state:'READY',message:null,evidenceKey:'a'.repeat(64),metrics:{required:28800000,compensated:1800000,remainingDeficit:0,approvedOvertime:3600000,paidPresence:32400000},snapshotId:null},{employeeUserId:'b',fullName:'کارمند ب',personnelCode:'2',state:'BLOCKED',message:'مرخصی بلاتکلیف',evidenceKey:null,metrics:null,snapshotId:null},{employeeUserId:'c',fullName:'کارمند ج',personnelCode:'3',state:'STALE',message:'نسخه قدیمی',evidenceKey:'c'.repeat(64),metrics:{required:28800000,compensated:0,remainingDeficit:0,approvedOvertime:0,paidPresence:28800000},snapshotId:'prior'}]});
function renderBatch(){cursor=refCursor=0;return batchUi.MonthlyReviewBatch({periodId:'p',revision:7});}
const batchButton=(label)=>walk(renderBatch(),n=>n.type==='button'&&text(n).includes(label))[0];
test('batch JSX selects only eligible employees, posts exact evidence once and refreshes on success',async()=>{
 reset();const oldFetch=global.fetch,oldWindow=global.window,calls=[];global.window={confirm:()=>true};let finish;
 global.fetch=async(url,opts)=>{calls.push({url,opts});if(opts.method==='POST')return new Promise(resolve=>finish=resolve);return {ok:true,json:async()=>batchPage()};};
 try{batchButton('بررسی و تازه‌سازی').props.onClick();await flush();const checks=walk(renderBatch(),n=>n.type==='input');assert.deepEqual(checks.map(x=>x.props.disabled),[false,true,false]);batchButton('انتخاب موارد آماده').props.onClick();const save=batchButton('ثبت گروهی');save.props.onClick();save.props.onClick();assert.equal(calls.length,2);const body=JSON.parse(calls[1].opts.body);assert.deepEqual(body,{periodId:'p',revision:7,entries:[{employeeUserId:'a',evidenceKey:'a'.repeat(64)},{employeeUserId:'c',evidenceKey:'c'.repeat(64)}]});finish({ok:true,json:async()=>({...body,reviewOnly:true,payrollIntegrated:false,rows:body.entries.map((e,i)=>({...e,snapshotId:`s${i}`}))})});await flush();assert.equal(calls.length,3);assert.match(text(renderBatch()),/نسخه بازبینی معتبر ثبت/);assert.equal(walk(renderBatch(),n=>n.type==='input').filter(n=>n.props.checked).length,0);}finally{global.fetch=oldFetch;global.window=oldWindow;reset();}
});
test('batch JSX clears failed or stale response and never retries a failed write',async()=>{
 reset();const oldFetch=global.fetch,oldWindow=global.window;global.window={confirm:()=>true};let posts=0;global.fetch=async(_,opts)=>opts.method==='POST'?(posts++,{ok:false,json:async()=>({error:'شواهد تغییر کرد'})}):{ok:true,json:async()=>batchPage()};
 try{batchButton('بررسی و تازه‌سازی').props.onClick();await flush();batchButton('انتخاب موارد آماده').props.onClick();batchButton('ثبت گروهی').props.onClick();await flush();assert.equal(posts,1);assert.equal(walk(renderBatch(),n=>n.type==='input').length,0);assert.match(text(renderBatch()),/شواهد تغییر کرد/);assert.equal(batchButton('ثبت گروهی'),undefined);}finally{global.fetch=oldFetch;global.window=oldWindow;reset();}
});


test('HR table opens selected employee calendar directly; personal calendar is primary and legacy calculations are removed',()=>{
 const hr=read('app/(erp)/hr/attendance/monthly/page.tsx'),me=read('app/(erp)/attendance/my/page.tsx'),detail=read('components/attendance/monthly-deficit-preview.tsx');
 assert.match(hr,/setCalendarSelection\(\{ periodId: data.period.id, employee: \{ userId: row.employeeUserId/);
 assert.match(hr,/initialEmployee=\{calendarEmployee\}/);assert.match(hr,/scrollIntoView/);
 assert.ok(detail.indexOf('calendar={preview.calendar}')<detail.indexOf('<UnifiedWorkResult preview={preview} employee={selected}'));
 assert.match(detail,/details open=\{!preview.calendar\}/);
 assert.ok(me.indexOf('<PersonalWorktimeCalendar')<me.indexOf('سوابق و درخواست اصلاح تردد'));
 assert.doesNotMatch(me,/title="کارکرد خالص"|title="اضافه‌کاری پیشنهادی"|function Metric|خلاصه عملکرد حضور و غیاب/);
 assert.match(me,/openCorrection\(record.id\)/);assert.match(me,/\/api\/attendance\/me\/corrections/);
});
test('selected employee auto-loads without a directory query and aborts on unmount',async()=>{
 reset();const prev=global.fetch,calls=[];global.fetch=(url,opts)=>new Promise(resolve=>calls.push({url,opts,resolve}));
 try{cursor=refCursor=0;ui.MonthlyDeficitPreview({periodId:'period01',initialEmployee:employees[1]});assert.equal(calls.length,1);assert.match(calls[0].url,/employeeUserId=employee02$/);calls[0].resolve({ok:true,json:async()=>fixture('employee02')});await flush();assert.ok(state[6]);assert.equal(state[5].userId,'employee02');cleanup();assert.equal(calls[0].opts.signal.aborted,true);}finally{global.fetch=prev;reset();}
});

test('calendar cells open exact HR daily calculations but personal calendar displays only clock times',()=>{
 reset();const grid=load('components/attendance/worktime-calendar.tsx',{'react':react,'react/jsx-runtime':runtime,'@/modules/attendance/deficit-preview-view':view});
 const preview=parse();const cal={schemaVersion:1,days:[{date:'2026-11-28',entries:['2026-11-28T04:30:00.000Z'],exits:['2026-11-28T10:30:00.000Z']}]};
 function renderGrid(details){cursor=0;return grid.WorktimeCalendarGrid({calendar:cal,details});}
 const initial=renderGrid(preview.rows);const cell=walk(initial,n=>n.type==='button')[0];assert.equal(cell.props['aria-pressed'],false);cell.props.onClick();const selected=renderGrid(preview.rows);assert.equal(walk(selected,n=>n.type==='button')[0].props['aria-pressed'],true);assert.match(text(selected),/جبران کسری/);assert.match(text(selected),/کسری نهایی موقت/);assert.match(text(selected),/وقفه میان شیفت/);
 reset();const personal=renderGrid(undefined);assert.equal(walk(personal,n=>n.type==='button').length,0);assert.doesNotMatch(text(personal),/جبران کسری|کسری نهایی|موظفی/);assert.match(text(personal),/ورود/);assert.match(text(personal),/خروج/);reset();
});

test('whole-period readiness button displays validated counts and never grants close permission',async()=>{
 reset();const old=global.fetch,calls=[];global.fetch=async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({periodId:'p',revision:7,periodStatus:'OPEN',asOf:'2026-11-30T00:00:00Z',total:2,counts:{READY:0,SAVED:2,STALE:0,BLOCKED:0,SELF_REVIEW:0},allCurrent:true,reviewOnly:true,payrollIntegrated:false,canClose:false})};};
 try{batchButton('بررسی آمادگی کل دوره').props.onClick();await flush();assert.equal(calls.length,1);assert.match(calls[0].url,/mode=readiness/);assert.equal(calls[0].opts.cache,'no-store');assert.match(text(renderBatch()),/تمام نسخه‌های بازبینی مشمولان/);assert.match(text(renderBatch()),/مجوز قفل ماه یا پرداخت نیست/);}
 finally{global.fetch=old;reset();}
});


test('final release UI uses explicit verified receipt and never labels an unlocked source as closed',async()=>{
 reset();const contract=load('modules/attendance/monthly-final-release-contract.ts');const finalUi=load('components/attendance/monthly-final-release.tsx',{'react':react,'react/jsx-runtime':runtime,'@/modules/attendance/monthly-final-release-contract':contract});
 const renderFinal=()=>{cursor=refCursor=0;return finalUi.MonthlyFinalRelease({periodId:'p',revision:7});};const find=label=>walk(renderFinal(),n=>n.type==='button'&&text(n).includes(label))[0];
 const previousFetch=global.fetch,previousWindow=global.window,calls=[];global.window={confirm:()=>true};
 const input={periodId:'p',revision:7,evidenceKey:'a'.repeat(64),previousReleaseId:null};const receipt={releaseId:'r1',periodId:'p',revision:7,evidenceKey:input.evidenceKey,sequence:1,count:2,releasedAt:'2026-11-30T00:00:00Z',worktimeFinalized:true,sourceLocked:false,payrollIntegrated:false};
 let saved=false;global.fetch=async(url,opts)=>{calls.push({url,opts});if(opts.method==='POST'){assert.deepEqual(JSON.parse(opts.body),input);saved=true;return {ok:true,json:async()=>receipt};}return {ok:true,json:async()=>({periodId:'p',revision:7,count:2,state:saved?'CURRENT':'READY',input:saved?null:input,receipt:saved?receipt:null,message:null,sourceLocked:false,payrollIntegrated:false})};};
 try{assert.equal(find('ثبت نسخه نهایی'),undefined);assert.equal(find('دریافت خروجی'),undefined);find('بررسی سند نهایی').props.onClick();await flush();const save=find('ثبت نسخه نهایی');assert.ok(save);save.props.onClick();save.props.onClick();await flush();assert.equal(calls.filter(c=>c.opts.method==='POST').length,1);assert.ok(find('دریافت خروجی'));assert.match(text(renderFinal()),/قفل اطلاعات خام ماه/);assert.match(text(renderFinal()),/نسخه نهایی جاری و منطبق/);assert.match(read('app/(erp)/hr/attendance/monthly/page.tsx'),/<MonthlyFinalRelease key=/);}
 finally{global.fetch=previousFetch;global.window=previousWindow;reset();}
});
