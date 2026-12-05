const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),prefix='app/(erp)/production/',read=f=>fs.readFileSync(path.join(root,f),'utf8');
const jsx=(type,props,key)=>({type,props:props??{},key});const icons=new Proxy({},{get:(_,k)=>String(k)});
const walk=(n,p)=>Array.isArray(n)?n.flatMap(v=>walk(v,p)):!n||typeof n!=='object'||!n.props?[]:[...(p(n)?[n]:[]),...walk(n.props.children,p)];
const text=n=>Array.isArray(n)?n.map(text).join(' '):n==null||typeof n==='boolean'?'':typeof n==='object'?text(n.props?.children):String(n);
class E extends Error{constructor(message,statusCode){super(message);this.statusCode=statusCode;}}
const now='2026-11-26T06:00:00Z';
const fixtures={
 aps:{asOf:now,horizon:now,kits:[],operations:[],orderCoverage:[],planned:0,blocked:0,slotCount:0,activeBaselineCount:0,bookingCount:0,candidateCount:0,diagnostics:[]},
 maintenance:{actor:'actor',machines:[{id:'m1',code:'M1',name:'دستگاه '+ 'Z'.repeat(100),status:'ACTIVE',openTicketId:null},{id:'m2',code:'M2',name:'دستگاه دوم',status:'MAINTENANCE',openTicketId:'t2'},{id:'m3',code:'M3',name:'دستگاه سوم',status:'INACTIVE',openTicketId:null}],grants:{request:true,work:true,release:true},selected:null,tickets:[],events:[],hasNext:false},
 telemetry:{asOf:now,configure:true,machines:[{id:'m1',code:'M1',name:'دستگاه '+ 'X'.repeat(100),status:'ACTIVE',connection:'RECENT',state:'RUNNING',counter:'100',sequence:1,observedAt:now,receivedAt:now,revision:1,enabled:true},{id:'m2',code:'M2',name:'دستگاه دوم',status:'ACTIVE',connection:'STALE',state:'IDLE',counter:null,sequence:null,observedAt:null,receivedAt:null,revision:0,enabled:false}]},
 targets:{rows:[{assignmentId:'a1',operatorName:'اپراتور نمونه',operationName:'بافت',machineName:'دستگاه',orderNumber:'O1',outputUnit:'PIECE',startsAt:now,endsAt:now,revision:1,quantity:'100',plannedMinutes:480,stale:false,canEdit:true},{assignmentId:'a2',operatorName:'اپراتور دوم',operationName:'برش',machineName:'دستگاه دوم',orderNumber:'O2',outputUnit:'PIECE',startsAt:now,endsAt:now,revision:0,quantity:null,plannedMinutes:null,stale:false,canEdit:false}],history:[]},
 variance:{kits:[],detail:null,hasNext:false},
 quality:{days:30,performance:[],sources:[],cases:[],causeSummary:[],limits:{assignments:false,sources:false,cases:false}},
 routing:{products:[],versions:[],truncated:{products:false,versions:false}},
 standards:{days:30,machines:[],steps:[],standards:[],observations:[],limits:{},note:''},
 consumption:{handoffs:[],throughput:[],page:1,totalPages:1,total:0},
 returns:{candidates:[],locations:[],requests:[],totalPages:1},
 scan:{kitId:'kit1',qrCode:'KIT-123',sequence:1,orderNumber:'ORDER-01',targetFinishedPieces:100,isOperator:true,isSupervisor:false,isSender:false,canSend:false,peerAssignmentId:null,current:{id:'h1',sequence:1,status:'ACCEPTED',inputQuantity:'100',inputUnit:'PIECE',outputUnit:'PIECE',goodQuantity:null,rejectedQuantity:null,notes:null,routingStep:{operationName:'بافت کابل',operatorReview:false,requiresQC:false},assignment:{operatorUserId:'actor',machine:{name:'دستگاه نمونه',code:'M1'}}},nextStep:null,assignments:[],nextInput:null,blockedReason:null,completed:false},
};
function harness(options={}){
 let stateIndex=0,depth=0;const modules=new Map(),calls=[];
 const react={useState(v){const i=stateIndex++;return [depth===0&&Object.hasOwn(options.states??{},i)?options.states[i]:typeof v==='function'?v():v,()=>{}]},useRef:v=>({current:v}),useEffect:()=>{},useMemo:f=>f(),useCallback:f=>f,useId:()=>':sample:'};
 const service=(key)=>async(...a)=>{calls.push([key,...a]);if(options.error)throw new E('نمونه خطای دریافت',409);return options.data??fixtures[key]};
 const mocks={'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'next/link':{__esModule:true,default:'Link'},'next/image':{__esModule:true,default:'Image'},'lucide-react':icons,'qrcode':{__esModule:true,default:{}},'next/navigation':{redirect:s=>{throw Error(s)},useSearchParams:()=>new URLSearchParams(),useRouter:()=>({refresh:()=>{}})},'@/modules/permissions/page-access':{requirePagePermission:async p=>{calls.push(['page',p]);return {id:'actor'}}},'@/modules/permissions/access-control':{checkPermission:async({permission})=>({allowed:!(options.deny??[]).includes(permission),scopes:(options.own??[]).includes(permission)?['OWN']:['ALL']})},
 '@/modules/production/aps-policy':{APS_VIEW:'production.aps.view',ApsError:E,parseApsQuery:()=>({days:7,buffer:0,now:new Date(now),scope:'orders'})},'@/modules/production/aps-service':{readAps:service('aps')},'@/modules/production/aps-baseline-policy':{APS_APPROVE:'production.aps.approve',buildBaselineEvidence:()=>({})},'@/modules/production/aps-baseline-service':{listApsBaselines:async()=>({active:[],history:[]}),baselineToken:()=>''},
 '@/modules/production/maintenance-policy':{MaintenanceError:E,MAINTENANCE_STATUSES:['OPEN','IN_PROGRESS','AWAITING_RELEASE','CLOSED'],parseMaintenanceQuery:()=>({status:'OPEN_CASES',page:1,eventPage:1})},'@/modules/production/maintenance-service':{readMaintenance:service('maintenance')},
 '@/modules/production/device-telemetry-policy':{TelemetryError:E},'@/modules/production/device-telemetry-service':{readDeviceTelemetry:service('telemetry')},
 '@/modules/production/daily-target-policy':{DailyTargetError:E,TARGET_VIEW:'production.performance.target.view',parseTargetDay:()=>new Date(now)},'@/modules/production/daily-target-service':{readDailyTargets:service('targets')},
 '@/modules/production/material-variance-policy':{MaterialVarianceError:E},'@/modules/production/material-variance-service':{parseVarianceQuery:()=>({order:'',page:1}),readVariance:service('variance')},};
 function resolveSource(base){for(const f of [base,base+'.ts',base+'.tsx'])if(fs.existsSync(path.join(root,f))&&fs.statSync(path.join(root,f)).isFile())return f;throw Error('missing source '+base);}
 function load(file){if(modules.has(file))return modules.get(file);const code=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true},reportDiagnostics:true});assert.deepEqual(code.diagnostics.filter(d=>d.category===1),[],file);const m={exports:{}};modules.set(file,m.exports);const req=k=>{if(Object.hasOwn(mocks,k))return mocks[k];if(k.startsWith('@/'))return load(resolveSource(k.slice(2)));if(k.startsWith('.'))return load(resolveSource(path.posix.normalize(path.posix.join(path.posix.dirname(file),k))));throw Error('unexpected import '+k+' '+file);};new Function('require','module','exports',code.outputText)(req,m,m.exports);modules.set(file,m.exports);return m.exports;}
 function expand(n){if(Array.isArray(n))return n.map(expand);if(!n||typeof n!=='object'||!n.props)return n;if(typeof n.type==='function'){depth++;try{return expand(n.type(n.props));}finally{depth--;}}return {...n,props:{...n.props,children:expand(n.props.children)}};}
 async function render(file,props={}){stateIndex=0;return expand(await load(prefix+file+'.tsx').default({searchParams:Promise.resolve({}),...props}));}
 return {render,load,calls};
}
const scenarios=[['aps','aps/page',{},{}],['maintenance','maintenance/page',{},{}],['telemetry','device-telemetry/page',{},{}],['targets','daily-targets/page',{},{}],['variance','material-variance/page',{},{}],['consumption','consumption/consumption-client',{currentUserId:'actor',canApprove:true},{states:{0:fixtures.consumption}}],['quality','quality/quality-analytics-client',{currentUserId:'actor',canReview:true},{states:{1:fixtures.quality}}],['standards','standards/operation-standards-client',{currentUserId:'actor',canCreate:true,canApprove:true},{states:{1:fixtures.standards}}],['routing','routings/routing-client',{currentUserId:'actor',canEdit:true,canApprove:true},{states:{0:fixtures.routing}}],['planning','shifts/planning/planning-client',{canManage:true,canApprove:true},{}],['inspections','inspections/inspection-client',{canPlan:true,canInspect:true},{}],['returns','returns/returns-client',{canRequest:true},{states:{0:fixtures.returns}}],['receipt','finished-receipts/finished-receipt-client',{},{}],['scan','stations/scan/scan-client',{},{}],['scanAccepted','stations/scan/scan-client',{},{states:{0:'KIT-123',1:fixtures.scan,2:'90',3:'10'}}],['mrp','mrp/page-client',{canViewLinkedPurchases:true},{states:{1:[{id:'p1',sku:'USB-01',name:'کابل شارژ '+ 'X'.repeat(90),baseUnit:'PIECE',itemType:'FINISHED_GOOD'}],2:1,3:'p1',5:false,9:{complete:true,issues:[],lines:[{itemId:'i1',sku:'MAT1',name:'ماده '+ 'Y'.repeat(100),baseUnit:'METER',required:'100',allocatedFromStock:'100',uncovered:'0',uncertainStockExcluded:'0',type:'BUY'}]}}}],['setup','mrp/setup/page-client',{canCreateItem:true,canCreateBom:true,canApproveBom:true},{}]];
const chart=(t,title)=>walk(t,n=>n.type==='figure'&&n.props['aria-label']===title)[0];
for(const [name,file,props,options] of scenarios)test('specialist actual JSX '+name,async()=>{const t=await harness(options).render(file,props);const main=walk(t,n=>n.type==='main')[0];assert.ok(main);assert.match(main.props.className,/max-w-\[1700px\]/);assert.ok(walk(t,n=>n.type==='h1').length===1);assert.ok(walk(t,n=>typeof n.props.className==='string'&&n.props.className.includes('bg-linear-to-br')).length>=1);});
test('permission denied before APS and material variance read',async()=>{for(const [file,key] of [['aps/page','aps'],['material-variance/page','variance']]){const h=harness({own:['production.work_order.view']});await assert.rejects(h.render(file),/forbidden/);assert.ok(!h.calls.some(c=>c[0]===key));}});
test('read errors preserve recovery links',async()=>{for(const file of ['aps/page','maintenance/page','device-telemetry/page','daily-targets/page','material-variance/page']){const t=await harness({error:true}).render(file);assert.match(text(t),/نمونه خطای دریافت/);assert.ok(walk(t,n=>n.props.role==='alert').length);}});
test('charts use counts from the exact supplied records, not example metrics',async()=>{const t=await harness().render('daily-targets/page');const c=chart(t,'وضعیت ثبت اهداف روز');assert.ok(c);assert.match(text(c),/۲/);assert.match(text(c),/بدون هدف ۱/);const m=await harness().render('maintenance/page');assert.match(text(chart(m,'وضعیت ثبتی دستگاه‌ها')),/کل رکوردها/);const tel=await harness().render('device-telemetry/page');assert.match(text(chart(tel,'وضعیت ارتباط تجهیزات')),/داده قدیمی ۱/);});
test('empty or absent overview does not manufacture chart data',async()=>{const p={currentUserId:'actor',canReview:true};const t=await harness().render('quality/quality-analytics-client',p);assert.equal(walk(t,n=>n.type==='figure').length,0);const t2=await harness({states:{1:fixtures.quality}}).render('quality/quality-analytics-client',p);assert.match(text(chart(t2,'وضعیت پرونده‌های علت ضایعات')),/رکوردی/);});
test('read-only roles retain no create operations in routing, standards or inspection',async()=>{const r=await harness({states:{0:fixtures.routing}}).render('routings/routing-client',{currentUserId:'actor',canEdit:false,canApprove:false});assert.doesNotMatch(text(r),/تعریف نسخه جدید مسیر/);const s=await harness({states:{1:fixtures.standards}}).render('standards/operation-standards-client',{currentUserId:'actor',canCreate:false,canApprove:false});assert.doesNotMatch(text(s),/تعریف پیش‌نویس نرخ استاندارد/);assert.ok(chart(s,'نسخه‌های استاندارد'));});
test('scan acceptance still shows operator output but never independent supervisor control',async()=>{const t=await harness({states:{0:'KIT-123',1:fixtures.scan,2:'90',3:'10'}}).render('stations/scan/scan-client');assert.match(text(t),/ثبت اتمام کار/);assert.doesNotMatch(text(t),/کنترل فیزیکی خروجی توسط مسئول شیفت/);});
module.exports={harness,scenarios,fixtures,walk,text};

// UX4: role-specific guidance is presentation only, never a new authorization source.
test('pack guidance separates acceptance, work, quality, transfer and warehouse receipt',()=>{
 const {packGuide}=harness().load('modules/production/operator-workspace-view.ts');const base=fixtures.scan;
 assert.match(packGuide({...base,current:{status:'OFFERED'}}).title,/تحویل بگیر/);
 assert.match(packGuide({...base,current:{status:'OFFERED'},isOperator:false,isSender:true}).title,/منتظر دریافت/);
 assert.match(packGuide(base).title,/خروجی کار/);
 assert.match(packGuide({...base,current:{status:'SUBMITTED'},isOperator:false,isSupervisor:true,quality:{state:'HELD'}}).title,/کنترل کیفیت/);
 assert.match(packGuide({...base,current:{status:'SUBMITTED'},isOperator:false,peerAssignmentId:'a2'}).title,/مستقل/);
 assert.match(packGuide({...base,current:{status:'VERIFIED'},canSend:true,nextStep:{},assignments:[]}).title,/مقصد قابل انتخاب نیست/);
 assert.match(packGuide({...base,current:{status:'VERIFIED'},canSend:true,nextStep:{},assignments:[{}]}).title,/ایستگاه بعد/);
 assert.match(packGuide({...base,current:{status:'VERIFIED'},blockedReason:'گزارش مصرف'}).detail,/گزارش مصرف/);
 assert.match(packGuide({...base,completed:true}).detail,/به معنی رسید قطعی.*نیست/);
});
test('operator scan shows next action, Persian units, original QR and no supervisor action',async()=>{
 const t=await harness({states:{0:'KIT-123',1:fixtures.scan,2:'90',3:'10'}}).render('stations/scan/scan-client');
 assert.match(text(t),/اقدام بعدی/);assert.match(text(t),/خروجی کار را ثبت کن/);assert.match(text(t),/خروجی سالم \( عدد \)/);assert.match(text(t),/KIT-123/);
 assert.equal(walk(t,n=>n.type==='input'&&n.props.inputMode==='decimal').length,2);
 assert.doesNotMatch(text(t),/تأیید خروجی کنترل‌شده/);
});
test('QR lookup disables entry while loading, offers no old action and supports keyboard form',async()=>{
 const t=await harness({states:{0:'KIT-123',12:true}}).render('stations/scan/scan-client');
 const input=walk(t,n=>n.type==='input'&&n.props.id==='pack-qr')[0];assert.equal(input.props.disabled,true);assert.ok(walk(t,n=>n.type==='form').length);assert.doesNotMatch(text(t),/ثبت اتمام کار/);
 const source=read(prefix+'stations/scan/scan-client.tsx');assert.match(source,/setLoading\(true\); setScan\(null\)/);assert.match(source,/if \(id !== requestId.current\) return;/);assert.match(source,/if \(!scan \|\| busy \|\| loading\) return;/);
});
test('QC held state disables independent count and keeps quality explanation',async()=>{
 const scan={...fixtures.scan,isOperator:false,isSupervisor:true,current:{...fixtures.scan.current,status:'SUBMITTED'},quality:{state:'HELD',goodQuantity:null,rejectedQuantity:null}};
 const t=await harness({states:{0:'KIT-123',1:scan,2:'90',3:'10'}}).render('stations/scan/scan-client');assert.match(text(t),/منتظر کنترل کیفیت/);
 assert.equal(walk(t,n=>n.type==='button'&&text(n)==='تأیید خروجی کنترل‌شده')[0].props.disabled,true);
});
const materialRow={kitLineId:'line1',itemName:'کابل خام',itemSku:'RAW-01',batchNumber:'B1',unit:'METER',totalAllocated:'105',remainingBefore:'105'};
const materialHandoff={id:'h1',status:'VERIFIED',sequence:1,orderNumber:'ORD-01',kitSequence:1,machineName:'برش',operationName:'برش کابل',operatorId:'actor',operatorName:'اپراتور',supervisorId:'other',availableLines:[materialRow],report:null,goodQuantity:'100',outputUnit:'PIECE'};
const materialOverview={handoffs:[materialHandoff],throughput:[],page:1,totalPages:1,total:1};
test('material cards expose exactly three editable fields on owned eligible station; no horizontal input table',async()=>{
 const t=await harness({states:{0:materialOverview,1:'h1',3:[{kitLineId:'line1',consumedQuantity:'100',scrapQuantity:'2',observedRemaining:'3'}]}}).render('consumption/consumption-client',{currentUserId:'actor',canApprove:false});
 const inputs=walk(t,n=>n.type==='input'&&n.props.inputMode==='decimal');assert.equal(inputs.length,3);assert.deepEqual(inputs.map(i=>i.props.value),['100','2','3']);assert.match(text(t),/مانده شمارش‌شده/);assert.match(text(t),/شناسه ثبت ایستگاه/);assert.doesNotMatch(text(t),/تأیید مانده و مصرف/);
 const no=await harness({states:{0:materialOverview,1:'h1'}}).render('consumption/consumption-client',{currentUserId:'foreign',canApprove:false});assert.equal(walk(no,n=>n.type==='input'&&n.props.inputMode==='decimal').length,0);assert.doesNotMatch(text(no),/ثبت گزارش مصرف اپراتور/);
});
test('material filtering is limited to loaded page and does not change selected evidence',async()=>{
 const t=await harness({states:{0:materialOverview,11:'ناموجود'}}).render('consumption/consumption-client',{currentUserId:'actor',canApprove:false});assert.match(text(t),/در صفحه فعلی نتیجه‌ای یافت نشد/);
 assert.equal(walk(t,n=>n.type==='button'&&n.props['aria-pressed']!==undefined).length,0);
 const {materialReportLabel,operatorUnit}=harness().load('modules/production/operator-workspace-view.ts');assert.equal(materialReportLabel('SUBMITTED'),'منتظر تأیید');assert.equal(operatorUnit('METER'),'متر');assert.equal(operatorUnit('NEW'),'NEW');
});
test('inspection separates setup from execution and does not introduce actions for denied roles',async()=>{
 const t=await harness().render('inspections/inspection-client',{canPlan:true,canInspect:true});assert.ok(walk(t,n=>n.type==='details'&&text(n).includes('تنظیم طرح بازرسی')).length);assert.match(text(t),/پیدا کردن پک برای بازرسی/);
 const inspector=await harness().render('inspections/inspection-client',{canPlan:false,canInspect:true});assert.doesNotMatch(text(inspector),/ثبت طرح ثابت|دریافت مراحل مسیر تولید/);
 const planner=await harness().render('inspections/inspection-client',{canPlan:true,canInspect:false});assert.doesNotMatch(text(planner),/پیدا کردن پک برای بازرسی/);
});
test('return screen preserves request permission and distinction between document and stock receipt',async()=>{
 const t=await harness({states:{0:fixtures.returns}}).render('returns/returns-client',{canRequest:false});assert.match(text(t),/مجوز سراسری تأیید دستور تولید/);assert.match(text(t),/ثبت درخواست به معنی افزایش موجودی نیست/);assert.doesNotMatch(text(t),/ثبت درخواست و صدور QR برگشت/);
});

// UX6: mobile evidence and exact finished-receipt states.
test('mobile evidence card preserves zero, null, signed value and exact string',()=>{
 const {EvidenceCard}=harness().load('components/production/production-ui.tsx');const t=EvidenceCard({title:'بچ نمونه',fields:[['صفر',0],['نامعلوم',null],['اختلاف','-2.1250'],['مقدار','100.0000']]});
 assert.match(text(t),/صفر 0/);assert.match(text(t),/نامعلوم —/);assert.match(text(t),/-2\.1250/);assert.match(text(t),/100\.0000/);assert.equal(walk(t,n=>n.type==='button').length,0);
});
const finishedFixture={grants:{request:true,receive:true,quality:true},kitId:'kit1',sequence:1,order:'ORD-1',product:'کابل',quantity:'100',reason:null,canRequest:false,locations:[],locationsTruncated:false,receipts:[]};
function finishedState(status,extra={}){return {...finishedFixture,...extra,receipts:[{id:'fr1',revision:1,status,quantity:'100',requestedAt:now,receivedAt:null,inspectedAt:null,requestNote:'note',receiptNote:null,qualityNote:null,batch:null,destinationLocation:{name:'قفسه',warehouse:{name:'انبار'}}}]};}
test('finished receipt explicitly distinguishes quarantine and quality without enabling foreign roles',async()=>{
 for(const [status,grants,expected,action] of [['REQUESTED',{request:false,receive:true,quality:false},'شمارش فیزیکی و تصمیم دریافت','تأیید دریافت در قرنطینه'],['RECEIVED',{request:false,receive:false,quality:true},'شمارش و کنترل کیفیت مستقل','تأیید کیفیت و آزادسازی'],['APPROVED',{request:false,receive:true,quality:true},'به معنی ارسال سفارش نیست',null],['BLOCKED',{request:false,receive:true,quality:true},'بچ مسدود کیفیت است',null],['RECEIVED',{request:false,receive:true,quality:false},'منتظر کنترل کیفیت مستقل',null]]){
  const t=await harness({states:{0:'KIT-123',1:'KIT-123',2:finishedState(status,{grants})}}).render('finished-receipts/finished-receipt-client');assert.ok(text(t).includes(expected),status);const buttons=walk(t,n=>n.type==='button');if(action){const b=buttons.find(b=>text(b).includes(action));assert.ok(b);assert.equal(b.props.disabled,true);}else assert.equal(buttons.length,1);
 }
});
test('finished receipt request guide does not turn a blocked or foreign QR into an action',async()=>{
 const t=await harness({states:{0:'KIT-123',1:'KIT-123',2:{...finishedFixture,canRequest:false,reason:'مصرف ناقص'}}}).render('finished-receipts/finished-receipt-client');assert.match(text(t),/نیازمند بررسی: مصرف ناقص/);assert.equal(walk(t,n=>n.type==='button').length,1);
 const other=await harness({states:{0:'KIT-OTHER',1:'KIT-123',2:{...finishedFixture,canRequest:true}}}).render('finished-receipts/finished-receipt-client');assert.equal(walk(other,n=>n.type==='button').length,1);assert.doesNotMatch(text(other),/ORD-1/);
});
test('quality case filter affects only displayed rows and independent review rights remain',async()=>{
 const c={id:'case1',handoffId:'h1',sourceId:'s1',sourceType:'MATERIAL',operatorId:'op1',revision:1,quantity:'2',unit:'METER',cause:'MACHINE_FAILURE',status:'REPORTED',note:'خرابی اول',reviewNote:null,reportedByUserId:'op1',reviewedByUserId:null,createdAt:now};const q={...fixtures.quality,cases:[c,{...c,id:'case2',sourceId:'s2',status:'CONFIRMED',note:'خرابی دوم'}]};const t=await harness({states:{1:q,10:'REPORTED'}}).render('quality/quality-analytics-client',{currentUserId:'actor',canReview:true});assert.match(text(t),/خرابی اول/);assert.doesNotMatch(text(t),/خرابی دوم/);assert.equal(walk(t,n=>n.type==='button'&&text(n)==='تأیید علت').length,1);const own=await harness({states:{1:q,10:'REPORTED'}}).render('quality/quality-analytics-client',{currentUserId:'op1',canReview:true});assert.equal(walk(own,n=>n.type==='button'&&text(n)==='تأیید علت').length,0);
});
test('quality stale range or read error suppresses old review and charts',async()=>{
 for(const states of [{0:7,1:fixtures.quality},{1:fixtures.quality,8:'خطا'},{1:fixtures.quality,6:true}]){const t=await harness({states}).render('quality/quality-analytics-client',{currentUserId:'actor',canReview:true});assert.equal(walk(t,n=>n.type==='figure').length,0);assert.match(text(t),/فهرست جاری در دسترس نیست/);}
});

test('scan shows documented holder, pending destination and exact material balance without claiming live stock',async()=>{
 const scan={...fixtures.scan,current:{...fixtures.scan.current,status:'OFFERED'},custody:{holder:'سرپرست نمونه',pending:'اپراتور مقصد',verifiedStages:1,returnState:null,receiptState:null,confirmedAt:now,materialAt:now,lines:[{id:'line1',sku:'RAW-01',name:'کانکتور نمونه',batch:'B-01',unit:'PIECE',allocated:'103',remaining:'2'}]}};
 const t=await harness({states:{0:'KIT-123',1:scan}}).render('stations/scan/scan-client');
 assert.match(text(t),/سرپرست نمونه/);assert.match(text(t),/اپراتور مقصد/);assert.match(text(t),/مانده تأییدشده:\s+2\s+عدد/);assert.match(text(t),/نه شمارش زنده یا موجودی آزاد انبار/);
 assert.match(text(t),/تأیید دریافت کامل مقدار ورودی/);
 const missing=await harness({states:{0:'KIT-123',1:{...scan,custody:null}}}).render('stations/scan/scan-client');assert.match(text(missing),/تطبیق تاریخچه تحویل و مانده مواد ممکن نشد/);assert.doesNotMatch(text(missing),/مانده تأییدشده:\s+0/);
});
