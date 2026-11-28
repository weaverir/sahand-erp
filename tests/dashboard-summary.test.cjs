const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const serviceFile = 'modules/dashboard/dashboard-summary-service.ts';
const pageFile = 'app/(erp)/dashboard/page.tsx';
const viewFile = 'app/(erp)/dashboard/page-client.tsx';
const DASH = 'dashboard.dashboard.view';
const SALES = 'sales.sales_order.view';
const PROD = 'production.work_order.view';
const STOCK = 'warehouse.stock.view';
const ITEMS = 'items.items.view';
const PURCHASE = 'warehouse.purchase_request.view';
const PACK = 'warehouse.packing.view';
const HR = 'hr.personnel.view';
const ACCOUNTING = 'accounting.payroll.view';
const ORG = 'organization.chart.view';
const all = [SALES, PROD, STOCK, ITEMS, PURCHASE, PACK, HR, ACCOUNTING, ORG];
const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
const code = new Map();
function load(file, imports) {
  if (!code.has(file)) {
    const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }, reportDiagnostics: true });
    assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
    code.set(file, out.outputText);
  }
  const m = { exports: {} };
  new Function('require','module','exports', code.get(file))(id => { assert.ok(Object.hasOwn(imports,id), id); return imports[id]; }, m, m.exports);
  return m.exports;
}
const insightPolicy=load('modules/dashboard/dashboard-insights-policy.ts',{});
const models = ['salesProductionReview', 'workOrder', 'productionMachine', 'stockReservation', 'warehousePurchaseRequest', 'warehousePackingManifest', 'employeeProfile','attendanceRecord','leaveRequest','productionStationHandoff','warehouseOrderDispatch','warehousePackingConfirmation'];
function harness(opts = {}) {
  const calls = [];
  const tx = Object.fromEntries(models.map((model,index) => [model, { count: async query => {
    calls.push({ model, query: structuredClone(query) });
    if (opts.fail === model) throw Error('private DB error');
    return opts.value ?? index + 1;
  }}]));
  tx.attendanceRecord.findMany=async query=>{calls.push({model:'attendanceRecord',query:structuredClone(query)});if(opts.fail==='attendanceRecord')throw Error('private DB error');return opts.attendance??[];};
  const prisma = { $transaction: async (fn, settings) => { calls.push({ transaction: settings }); return fn(tx); } };
  const service = load(serviceFile, {'server-only':{}, './dashboard-insights-policy':insightPolicy, '@/libs/prisma':{prisma}, '@/modules/permissions/access-control':{checkPermission:async (args, client) => {
    assert.equal(client, tx); assert.equal(args.userId, 'actor'); calls.push({ permission: args.permission });
    const granted = args.permission === DASH ? !opts.denyDashboard : (opts.grants ?? []).includes(args.permission);
    const scopes = opts.own?.includes(args.permission) ? ['OWN'] : ['ALL'];
    return { allowed: granted, scopes, activeAssignmentId: null, isSystemAdmin: false };
  }}});
  return { calls, read: (insights=false) => service.readDashboardSummary('actor',insights) };
}
const dataCalls = h => h.calls.filter(c => c.model);
const sections = d => d.sections.map(s => s.key);
const links = d => [...d.links, ...d.sections.flatMap(s => s.links)].map(l => l.href);
const section = (d,key) => d.sections.find(s => s.key === key);
test('all dashboard grants are checked in one repeatable-read transaction before any data read', async () => {
  const h = harness({grants:all}); const d = await h.read();
  assert.deepEqual(h.calls[0], {transaction:{isolationLevel:'RepeatableRead',timeout:20000}});
  assert.deepEqual(h.calls.slice(1,11).map(c=>c.permission), [DASH,...all]);
  assert.ok(h.calls.slice(11).every(c=>c.model));
  assert.deepEqual(sections(d), ['sales','production','warehouse','packing','hr']);
  assert.equal(dataCalls(h).length,15);
  assert.equal(new Date(d.checkedAt).toISOString(), d.checkedAt);
  assert.ok(d.sections.flatMap(s=>s.metrics).every(m=>Number.isSafeInteger(m.value)));
  assert.ok(links(d).includes('/accounting'));assert.ok(links(d).includes('/organization'));
});
test('revoked dashboard permission stops before module checks and database metrics', async()=>{
  const h=harness({grants:all,denyDashboard:true});assert.equal(await h.read(),null);assert.deepEqual(h.calls.slice(1),[{permission:DASH}]);
});
test('no module permissions returns only existing personal shortcuts and no aggregate queries',async()=>{
  const h=harness();const d=await h.read();assert.deepEqual(sections(d),[]);assert.deepEqual(links(d),['/attendance/my','/attendance/leave','/correspondence']);assert.deepEqual(dataCalls(h),[]);
});
test('non-global permissions never reveal company-wide counts or global routes',async()=>{
  const h=harness({grants:all,own:all});const d=await h.read();assert.deepEqual(sections(d),[]);assert.deepEqual(dataCalls(h),[]);assert.ok(!links(d).includes('/sales/orders'));assert.ok(!links(d).includes('/warehouse/stock'));assert.ok(!links(d).includes('/hr/personnel/current'));assert.ok(!links(d).includes('/production/machines'));assert.ok(!links(d).includes('/warehouse/packing-manifests'));
});
for(const [grant, expectedSections, expectedModels] of [[SALES,['sales'],['salesProductionReview']],[PROD,['production'],['workOrder','productionMachine']],[STOCK,['warehouse'],['stockReservation']],[HR,['hr'],['employeeProfile']],[PACK,[],[]],[PURCHASE,[],[]],[ITEMS,[],[]],[ACCOUNTING,[],[]],[ORG,[],[]]]) test('isolated module grant '+grant,async()=>{
  const h=harness({grants:[grant]});const d=await h.read();assert.deepEqual(sections(d),expectedSections);assert.deepEqual([...new Set(dataCalls(h).map(c=>c.model))],expectedModels);
});
for(const missing of [STOCK,ITEMS,SALES,PROD,PACK]) test('packing requires global '+missing,async()=>{
  const h=harness({grants:all,own:[missing]});const d=await h.read();assert.ok(!sections(d).includes('packing'));assert.ok(!links(d).includes('/warehouse/packing-manifests'));assert.ok(!dataCalls(h).some(c=>c.model==='warehousePackingManifest'));
});
for(const missing of [STOCK,ITEMS,PURCHASE]) test('purchase count requires global '+missing,async()=>{
  const h=harness({grants:all.filter(x=>x!==missing)});const d=await h.read();assert.ok(!links(d).includes('/warehouse/purchase-requests'));assert.ok(!dataCalls(h).some(c=>c.model==='warehousePurchaseRequest'));
});
test('sales filters are actual desk records, dispatch requires a posted warehouse document',async()=>{
  const h=harness({grants:[SALES]});const d=await h.read();assert.deepEqual(dataCalls(h).map(c=>c.query.where),[{stage:'SALES_PENDING',salesOrder:{status:'DRAFT'}},{salesOrder:{status:{in:['CONFIRMED','IN_PRODUCTION']}}},{salesOrder:{status:'DISPATCHED',warehouseDispatch:{is:{delivery:{status:'POSTED'}}}}}]);assert.match(section(d,'sales').metrics[2].description,/نه تأیید دریافت مشتری/);
});
test('production status counts are not production output or live running devices',async()=>{
  const h=harness({grants:[PROD]});const d=await h.read();assert.deepEqual(dataCalls(h).map(c=>c.query.where),['RELEASED','IN_PROGRESS','PAUSED','MAINTENANCE'].map(status=>({status})));assert.match(section(d,'production').description,/نه شمارنده زنده/);
});
test('stock is record counts not quantities or mixed units',async()=>{
  const h=harness({grants:[STOCK,ITEMS,PURCHASE]});const d=await h.read();assert.deepEqual(dataCalls(h).map(c=>c.query.where),[{isActive:true},{status:'PENDING'}]);assert.match(section(d,'warehouse').metrics[0].description,/نه جمع واحدهای کالا/);
});
test('packing separates records from actual dispatch readiness',async()=>{
  const h=harness({grants:all});const d=await h.read();const q=dataCalls(h).filter(c=>c.model==='warehousePackingManifest').map(c=>c.query.where);assert.equal(q.length,3);for(const where of q){assert.equal(where.status,'DRAFT');assert.deepEqual(where.salesOrder.status.in,['CONFIRMED','IN_PRODUCTION']);}assert.deepEqual(q.map(v=>[v.physicalConfirmation,v.materialPosting]),[[{is:null},{is:null}],[{isNot:null},{is:null}],[{isNot:null},{isNot:null}]]);assert.match(section(d,'packing').description,/مجوز خروج یا نتیجه پیش‌بررسی حواله نیست/);
});
test('HR metrics count employment statuses only and never attendance or private fields',async()=>{
  const h=harness({grants:[HR]});const d=await h.read();assert.deepEqual(dataCalls(h).map(c=>c.query.where),['ACTIVE','ON_LEAVE','SUSPENDED'].map(employmentStatus=>({employmentStatus})));assert.match(section(d,'hr').description,/نه تردد/);assert.doesNotMatch(JSON.stringify(d),/employeeProfile|nationalId|salary|phone|actor/);
});
test('legitimate zero counts are kept; invalid counts never replaced with zero',async()=>{
  const h=harness({grants:all,value:0});const d=await h.read();assert.equal(d.sections.flatMap(s=>s.metrics).length,15);assert.ok(d.sections.flatMap(s=>s.metrics).every(m=>m.value===0));for(const v of [-1,NaN,1.1,Infinity])await assert.rejects(harness({grants:[SALES],value:v}).read(),/Invalid dashboard count/);
});
test('DB failure aborts the snapshot, not a misleading partial success',async()=>{await assert.rejects(harness({grants:all,fail:'employeeProfile'}).read(),/private DB error/);});
const uiImports={'@/modules/dashboard/dashboard-insights-policy':insightPolicy,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'next/link':{__esModule:true,default:'Link'},'lucide-react':new Proxy({}, {get:(_,k)=>String(k)})};
const View=load(viewFile,uiImports).default;
function nodes(n,predicate) { if(Array.isArray(n))return n.flatMap(x=>nodes(x,predicate));if(!n||typeof n!=='object'||!n.props)return [];return [...(predicate(n)?[n]:[]),...nodes(n.props.children,predicate)]; }
function flatten(n){if(Array.isArray(n))return n.flatMap(flatten);if(!n||typeof n!=='object'||!n.props)return [String(n??'')];if(typeof n.type==='function')return flatten(n.type(n.props));return flatten(n.props.children);}
test('view renders real localized count and supplied links, no demo or invented trend',async()=>{
  const d=await harness({grants:[SALES],value:1234}).read();const tree=View({fullName:'کاربر',summary:d});const text=flatten(tree).join(' ');assert.ok(text.includes(new Intl.NumberFormat('fa-IR').format(1234)));assert.ok(text.includes('تهران'));assert.ok(text.includes('کاربر'));assert.doesNotMatch(text,/اطلاعات نمونه نمایشی|۱۲٪ افزایش/);const sc=nodes(tree,n=>typeof n.type==='function');assert.equal(sc.length,1);assert.deepEqual(nodes(sc[0].type(sc[0].props),n=>n.type==='Link').map(n=>n.props.href),['/sales/orders']);assert.ok(nodes(tree,n=>n.type==='form'&&n.props.action==='/dashboard'&&n.props.method==='get').length===1);
});
test('view renders empty scope and error states distinctly without sample or zero values',async()=>{
  const d=await harness().read();const empty=View({fullName:'کاربر',summary:d});assert.match(flatten(empty).join(' '),/آمار سراسری فقط/);const error=View({fullName:'کاربر',summary:null});assert.equal(nodes(error,n=>n.props.role==='alert').length,1);assert.deepEqual(nodes(error,n=>n.type==='Link'),[]);assert.match(flatten(error).join(' '),/هیچ مقدار نمونه/);assert.ok(!flatten(error).join(' ').includes('private DB error'));
});
function pageHarness(opts={}){
  const calls=[]; const view='DashboardView';
  const page=load(pageFile,{'react/jsx-runtime':uiImports['react/jsx-runtime'],'next/navigation':{redirect:where=>{calls.push(where);throw Error('REDIRECT');}},'./page-client':{__esModule:true,default:view},'@/modules/permissions/page-access':{requirePagePermission:async key=>{calls.push(key);if(opts.pageDenied)throw Error('DENIED');return {id:'session-user',fullName:'نام',email:'private@example.test'};}},'@/modules/dashboard/dashboard-summary-service':{readDashboardSummary:async (actor, insights)=>{assert.equal(insights,true);calls.push(actor);if(opts.error)throw Error('private');return opts.result??null;}}}).default;
  return {page,calls};
}
test('server page authenticates before read; actor from session not query or form',async()=>{
  const result={checkedAt:new Date().toISOString(),sections:[],links:[]};const h=pageHarness({result});const tree=await h.page({actor:'forged'});assert.deepEqual(h.calls,[DASH,'session-user']);assert.deepEqual(tree.props,{fullName:'نام',summary:result});
});
test('server page denial never reads dashboard and recheck denial redirects',async()=>{
  let h=pageHarness({pageDenied:true});await assert.rejects(h.page(),/DENIED/);assert.deepEqual(h.calls,[DASH]);h=pageHarness();await assert.rejects(h.page(),/REDIRECT/);assert.deepEqual(h.calls,[DASH,'session-user','/forbidden']);
});
test('server page database error returns generic no-data view',async()=>{const h=pageHarness({error:true});const tree=await h.page();assert.deepEqual(tree.props,{fullName:'نام',summary:null});});
test('read-only private server component retains route guard and existing shell theme classes',()=>{
  assert.match(read(serviceFile),/import "server-only"/);assert.doesNotMatch(read(serviceFile),/\.(create|update|delete|upsert|createMany|updateMany|deleteMany|\$executeRaw)\s*\(/);assert.doesNotMatch(read(viewFile),/["']use client["']|useEffect|fetch\(/);assert.match(read(viewFile),/sahand-dashboard/);assert.match(read(pageFile),/requirePagePermission\("dashboard.dashboard.view"\)/);assert.match(read('app/(erp)/dashboard/layout.tsx'),/requireModulePageAccess\("dashboard"\)/);assert.match(read('app/globals.css'),/\.erp-workspace\[data-theme="dark"\]/);
});

const day = new Date('2026-11-26T00:00:00Z');
const now = new Date('2026-11-26T09:00:00Z');
const dayRows = insightPolicy.dashboardDays(now);
const attendanceRow = {workDate:day,timeZone:'Asia/Tehran',status:'APPROVED',requiredMinutes:480,workedMinutes:420,approvedAt:new Date('2026-11-26T08:30:00Z'),approvedByUserId:'hr'};
test('Tehran day boundaries are half-open, adjacent, oldest to newest',()=>{
 const d=insightPolicy.dashboardDays(new Date('2026-11-25T20:30:00Z')); assert.equal(d.length,7);assert.equal(d[6].key,'2026-11-26');assert.equal(d[6].start.toISOString(),'2026-11-25T20:30:00.000Z');assert.equal(d[5].end.getTime(),d[6].start.getTime());assert.equal(insightPolicy.dashboardDays(new Date('2026-11-25T20:29:59Z'))[6].key,'2026-11-25');
});
test('approved work and HR schedule remain separate and missing days are null',()=>{
 const d=insightPolicy.personalAttendance(dayRows,[attendanceRow],'actor',now);assert.equal(d[6].worked,420);assert.equal(d[6].required,480);assert.ok(d.slice(0,6).every(x=>x.worked===null&&x.required===null));
});
for(const mutation of [{status:'OPEN'},{status:'COMPLETED'},{status:'REJECTED'},{status:'PENDING_REVIEW'},{timeZone:'UTC'},{approvedByUserId:null},{approvedByUserId:'actor'},{approvedAt:null},{approvedAt:new Date('2026-11-27')},{approvedAt:new Date('2026-11-24')},{workedMinutes:-1},{requiredMinutes:1.5},{workedMinutes:1441}])test('ambiguous or invalid attendance does not show a score '+JSON.stringify(mutation),()=>{
 const d=insightPolicy.personalAttendance(dayRows,[{...attendanceRow,...mutation}],'actor',now);assert.equal(d[6].worked,null);assert.equal(d[6].required,null);
});
test('duplicate assignments same day are not silently added together',()=>{assert.equal(insightPolicy.personalAttendance(dayRows,[attendanceRow,attendanceRow],'actor',now)[6].worked,null);});
test('chart segments use actual disjoint values, zero not divided by zero',()=>{assert.deepEqual(insightPolicy.chartSegments([25,75,0]),[{start:0,length:25},{start:25,length:75},{start:100,length:0}]);assert.deepEqual(insightPolicy.chartSegments([0,0]),[{start:0,length:0},{start:0,length:0}]);assert.throws(()=>insightPolicy.chartSegments([-1]));});
test('new dashboard self-only queries before any personal or aggregate trends, no foreign records',async()=>{
 const h=harness();const d=await h.read(true);assert.deepEqual(d.sections,[]);assert.deepEqual(d.insights.trends,[]);assert.deepEqual(d.insights.personal,[]);assert.equal(d.insights.labels.length,7);assert.deepEqual(dataCalls(h).map(c=>c.model),['attendanceRecord','leaveRequest']);const [a,l]=dataCalls(h);assert.deepEqual(a.query.where.employeeAssignment,{userId:'actor'});assert.equal(a.query.take,101);assert.deepEqual(l.query.where,{employeeUserId:'actor',status:{in:['PENDING','PARTIALLY_APPROVED']}});assert.deepEqual(Object.keys(a.query.select),['workDate','timeZone','status','requiredMinutes','workedMinutes','approvedAt','approvedByUserId']);assert.doesNotMatch(JSON.stringify(d),/approvedByUserId|employeeAssignment|actor/);
});
test('new dashboard revoked view stops all reads',async()=>{const h=harness({grants:all,denyDashboard:true});assert.equal(await h.read(true),null);assert.equal(dataCalls(h).length,0);});
test('own production scope gets only own verified handoffs, no company counts',async()=>{const h=harness({grants:[PROD],own:[PROD]});const d=await h.read(true);assert.deepEqual(d.sections,[]);assert.deepEqual(d.insights.trends,[]);assert.deepEqual(d.insights.personal.map(s=>s.key),['own-output']);const q=dataCalls(h).filter(c=>c.model==='productionStationHandoff');assert.equal(q.length,7);for(const c of q){assert.deepEqual(c.query.where.assignment,{operatorUserId:'actor'});assert.equal(c.query.where.status,'VERIFIED');assert.equal(c.query.where.submittedByUserId,'actor');assert.equal(c.query.where.acceptedByUserId,'actor');}});
test('sales global insight distinguishes own last decisions and total order arrivals',async()=>{const h=harness({grants:[SALES]});const d=await h.read(true);assert.deepEqual(d.insights.trends.map(s=>s.key),['sales-intake']);assert.deepEqual(d.insights.personal.map(s=>s.key),['sales-review']);const q=dataCalls(h).filter(c=>c.query.where.salesAt);assert.equal(q.length,7);assert.ok(q.every(c=>c.query.where.salesActorId==='actor'));assert.equal(dataCalls(h).filter(c=>c.query.where.createdAt).length,7);});
test('own sales permission does not grant sales desk insights',async()=>{const h=harness({grants:[SALES],own:[SALES]});const d=await h.read(true);assert.equal(d.insights.personal.length,0);assert.equal(d.insights.trends.length,0);assert.equal(dataCalls(h).filter(c=>c.model==='salesProductionReview').length,0);});
test('dispatch chart and personal confirmation have same global gates as packing page',async()=>{for(const missing of [STOCK,ITEMS,SALES,PROD,PACK]){const h=harness({grants:all,own:[missing]});const d=await h.read(true);assert.ok(!d.insights.trends.some(s=>s.key==='dispatch'));assert.ok(!dataCalls(h).some(c=>['warehouseOrderDispatch','warehousePackingConfirmation'].includes(c.model)));}const h=harness({grants:all});const d=await h.read(true);assert.deepEqual(d.insights.trends.map(s=>s.key),['sales-intake','production-complete','dispatch']);assert.deepEqual(d.insights.personal.map(s=>s.key),['sales-review','own-output','own-packing','own-dispatch']);for(const c of dataCalls(h).filter(c=>c.model==='warehouseOrderDispatch')){assert.equal(c.query.where.delivery.status,'POSTED');assert.equal(c.query.where.salesOrder.status,'DISPATCHED');}assert.equal(dataCalls(h).filter(c=>c.query.where.postedByUserId==='actor').length,7);assert.equal(dataCalls(h).filter(c=>c.query.where.verifiedByUserId==='actor').length,7);});
test('insights preserve bounded current-day ranges and seven exact values per series',async()=>{const h=harness({grants:all,value:0});const d=await h.read(true);assert.ok([...d.insights.trends,...d.insights.personal].every(s=>s.values.length===7&&s.values.every(x=>x===0)));const q=dataCalls(h).filter(c=>c.query.where.salesAt).map(c=>c.query.where.salesAt);assert.equal(q.length,7);assert.ok(q.every((v,i)=>v.lt>v.gte&&(i===0||v.gte.getTime()===q[i-1].lt.getTime())));assert.ok(q[6].lt.getTime()<=new Date(d.checkedAt).getTime()+1);});
test('large personal history fails closed as missing not zero',async()=>{const d=await harness({attendance:Array(101).fill(attendanceRow)}).read(true);assert.ok(d.insights.attendance.every(x=>x.worked===null));});
test('insight failure does not publish invented partial statistics',async()=>{await assert.rejects(harness({grants:all,fail:'attendanceRecord'}).read(true),/private DB error/);});
test('view is role-aware and renders charts without placeholders or global data for own-only account',async()=>{const d=await harness({grants:[PROD],own:[PROD]}).read(true);const tree=View({fullName:'کاربر',summary:d});const text=flatten(tree).join(' ');assert.match(text,/خروجی‌های تأییدشده من/);assert.match(text,/کارکرد من/);assert.match(text,/به معنای غیبت یا کارکرد صفر نیست/);assert.doesNotMatch(text,/فروش و سفارش‌ها|تولید و تجهیزات|روند هفتگی عملیات/);});
test('view shows only real per-unit distributions and weekly series, not synthetic efficiency',async()=>{const d=await harness({grants:all}).read(true);const tree=View({fullName:'کاربر',summary:d});const text=flatten(tree).join(' ');assert.match(text,/روند هفتگی عملیات/);assert.match(text,/حواله‌های خروج من/);assert.match(text,/امتیاز ارزیابی یا درصد راندمان نیست/);assert.match(read(viewFile),/section.key === "warehouse" \? \[\] : section.key === "production" \? section.metrics.slice\(0,3\)/);assert.match(read(viewFile),/strokeDasharray/);assert.match(read(viewFile),/bg-linear-to-br/);assert.doesNotMatch(read('app/globals.css'),/\.sahand-dashboard \.dash-hero/);});

// 34BT: test the actual rendered utility classes, not only the source text.
function renderedNodes(n) {
  if (Array.isArray(n)) return n.flatMap(renderedNodes);
  if (!n || typeof n !== 'object' || !n.props) return [];
  if (typeof n.type === 'function') return renderedNodes(n.type(n.props));
  return [n, ...renderedNodes(n.props.children)];
}
const hasClass=(n,c)=>String(n?.props?.className??'').split(/\s+/).includes(c);
test('Tailwind dashboard root and hero render direct layout utilities independently of custom dash selectors',async()=>{
  const tree=View({fullName:'کاربر',summary:await harness({grants:all}).read(true)});
  assert.ok(hasClass(tree,'grid')); assert.ok(hasClass(tree,'gap-4'));assert.ok(hasClass(tree,'min-w-0'));
  const hero=renderedNodes(tree).find(n=>n.type==='header');
  for(const c of ['flex','flex-col','sm:flex-row','rounded-2xl','bg-linear-to-br','p-5'])assert.ok(hasClass(hero,c),c);
  assert.ok(!hasClass(hero,'erp-section-heading'));
  assert.ok(renderedNodes(tree).every(n=>!String(n.props.className??'').split(/\s+/).some(c=>c.startsWith('dash-'))));
});
test('KPI grid, responsive panels, and dark theme are real static utility classes',async()=>{
  const tree=View({fullName:'کاربر',summary:await harness({grants:all}).read(true)});
  const grid=renderedNodes(tree).find(n=>n.props['aria-label']==='شاخص‌های اصلی');
  assert.ok(hasClass(grid,'grid'));assert.ok(hasClass(grid,'grid-cols-2'));assert.ok(hasClass(grid,'sm:grid-cols-[repeat(auto-fit,minmax(min(100%,172px),1fr))]'));
  const cards=grid.props.children;assert.equal(cards.length,5);for(const card of cards){assert.ok(hasClass(card,'rounded-2xl'));assert.ok(hasClass(card,'bg-[var(--db-panel)]'));assert.ok(hasClass(card,'flex'));}
  assert.ok(hasClass(tree,'[--db-panel:#fff]'));assert.ok(hasClass(tree,'group-data-[theme=dark]/theme:[--db-panel:#141f31]'));
});
test('Tailwind chart tracks and donut have explicit dimensions and meaningful SVG data',async()=>{
  const tree=View({fullName:'کاربر',summary:await harness({grants:all}).read(true)});const allNodes=renderedNodes(tree);
  assert.ok(allNodes.some(n=>hasClass(n,'h-24')&&hasClass(n,'items-end')));assert.ok(allNodes.some(n=>hasClass(n,'h-8')&&hasClass(n,'items-end')));
  assert.ok(allNodes.some(n=>hasClass(n,'size-32')&&hasClass(n,'relative')));
  assert.ok(allNodes.some(n=>n.type==='svg'&&n.props.viewBox==='0 0 112 112'));assert.ok(allNodes.some(n=>n.type==='circle'&&n.props.strokeDasharray));
  assert.ok(allNodes.some(n=>n.type==='svg'&&hasClass(n,'w-full')&&hasClass(n,'max-h-44')));
});
test('refresh has explicit contrast over global button rule, and empty/error modes retain styling',async()=>{
  for(const summary of [null,await harness().read(true)]){const tree=View({fullName:'کاربر',summary});const allNodes=renderedNodes(tree);const button=allNodes.find(n=>n.type==='button');assert.ok(hasClass(button,'bg-white'));assert.ok(hasClass(button,'text-blue-900!'));assert.ok(hasClass(button,'min-h-11'));assert.ok(hasClass(tree,'grid'));}
});
test('Tailwind source is explicit; dashboard-only CSS is removed without changing root import or shell theme',()=>{
  const css=read('app/globals.css');assert.match(css,/@import "tailwindcss";/);assert.match(css,/@source "\.\/\(erp\)\/dashboard";/);assert.doesNotMatch(css,/\.sahand-dashboard\b/);assert.match(css,/\.erp-workspace\[data-theme="dark"\]/);assert.match(read('components/layout/erp-shell.tsx'),/group\/theme/);
});
