const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const cache=new Map();
function load(file,imports={}){
 if(!cache.has(file)){
  const r=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});
  assert.deepEqual(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);cache.set(file,r.outputText);
 }
 const loaded={exports:{}};
 new Function('require','module','exports',cache.get(file))(key=>{assert.ok(Object.hasOwn(imports,key),key);return imports[key];},loaded,loaded.exports);return loaded.exports;
}
const policy=load('modules/sales/stock-production-request-policy.ts');
const kit=load('modules/production/material-kit-plan.ts');
const stock=load('modules/warehouse/stock-availability-policy.ts');
const order=load('modules/sales/order-policy.ts');
const material=load('modules/warehouse/material-kit-policy.ts',{'../production/material-kit-plan.ts':kit,'./stock-availability-policy.ts':stock});
const release=load('modules/sales/production-release-policy.ts',{'./order-policy.ts':order,'../production/material-kit-plan.ts':kit,'../warehouse/stock-availability-policy.ts':stock,'../warehouse/material-kit-policy.ts':material});
const id='c356e170-a92d-4c36-9fa3-80193a120005';
const create={id,sku:' FG-01 ',quantity:'۲۵۰',requestedDate:'',reason:'افزایش موجودی انبار'};
const review={id,version:'1',action:'APPROVED',reason:'تأیید تقاضای انبار'};
const current={id,itemId:'item1',quantity:250,createdById:'seller',status:'SUBMITTED',version:1};
const item={id:'item1',sku:'FG-01',name:'Cable',productProfile:{id:'profile1'}};
const bom={id:'bom1',lines:[{componentItemId:'raw1',quantity:'1',wastePercentage:'3',isOptional:false,componentItem:{sku:'RAW',name:'Connector',baseUnit:'PIECE',isActive:true}}]};
const route={id:'route1',createdByUserId:'author',approvedByUserId:'approver',approvedAt:new Date('2020-01-01'),steps:[{sequence:1,workCenterCode:'W1',inputUnit:'PIECE',outputUnit:'PIECE',incomingMultiplier:null,requiresQC:true,independentQcRequired:false,operatorReview:false,qualityPlan:null}]};
function harness({deny=[],own=[],prior=null,row=current,product=item,boms=[bom],routes=[route],cas=1,rows=[],auditError=null,writeError=null}={}){
 const calls=[];
 const rec=(name,result)=>async arg=>{calls.push([name,arg]);return result;};
 const tx={stockProductionRequest:{count:rec('count',rows.length),findMany:rec('rows',rows),findUnique:async arg=>{calls.push(['lookup',arg]);return arg.select.sku?prior:row;},create:async arg=>{calls.push(['create',arg]);if(writeError)throw writeError;return{id};},updateMany:rec('update',{count:cas})},item:{findFirst:rec('item',product)},bomVersion:{findMany:rec('bom',boms)},routingVersion:{findMany:rec('routing',routes)},auditLog:{create:async arg=>{calls.push(['audit',arg]);if(auditError)throw auditError;}}};
 const service=load('modules/sales/stock-production-request-service.ts',{'server-only':{},'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['transaction',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return{allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL']};}},'./stock-production-request-policy':policy,'./production-release-policy':release});
 return{service,calls};
}
const of=(h,name)=>h.calls.filter(c=>c[0]===name);
test('strict quantity, identity, date and input; Persian digits normalize and pilot limit is bounded',()=>{
 assert.equal(policy.parseStockProductionRequest(create).quantity,250);assert.equal(policy.parseStockProductionRequest(create).sku,'FG-01');
 for(const c of [{...create,quantity:'0'},{...create,quantity:'1.5'},{...create,quantity:'2001'},{...create,quantity:'1e2'},{...create,quantity:'-1'},{...create,requestedDate:'2027-02-29'},{...create,sku:''},{...create,id:'bad'},{...create,customer:'fake'}])assert.throws(()=>policy.parseStockProductionRequest(c));
 assert.equal(policy.parseStockProductionRequest({...create,quantity:'2000',requestedDate:'2028-02-29'}).requestedDate,'2028-02-29');
 assert.equal(policy.tehranDate(new Date('2026-12-05T20:30:00Z')),'2026-12-06');
 assert.deepEqual(policy.parseStockRequestQuery({}),{status:'ALL',page:1});
 for(const q of [{page:'0'},{status:['ALL']},{status:'RELEASED'},{extra:'x'}])assert.throws(()=>policy.parseStockRequestQuery(q));
 for(const r of [{...review,version:'0'},{...review,action:'RELEASED'},{...review,reason:''}])assert.throws(()=>policy.parseStockRequestReview(r));
});
test('each independent global permission precedes entity reads',async()=>{
 for(const [desk,method,raw] of [['sales','createStockProductionRequest',create],['production','reviewStockProductionRequest',review]])for(const key of [policy.STOCK_REQUEST_GRANTS[desk].base,policy.STOCK_REQUEST_GRANTS[desk].view,policy.STOCK_REQUEST_GRANTS[desk].write,'items.items.view'])for(const kind of ['deny','own']){
  const h=harness({[kind]:[key]});await assert.rejects(h.service[method]('actor',raw),{statusCode:403});assert.ok(h.calls.every(c=>['grant','transaction'].includes(c[0])));
 }
});
test('create only independent demand and audit, no order, finance or inventory writer',async()=>{
 const h=harness();assert.deepEqual(await h.service.createStockProductionRequest('seller',create),{id});
 assert.deepEqual(of(h,'item')[0][1].where,{sku:'FG-01',isActive:true,itemType:'FINISHED_GOOD',baseUnit:'PIECE'});
 const d=of(h,'create')[0][1].data;assert.equal(d.itemId,'item1');assert.equal(d.quantity,250);assert.equal(d.productName,'Cable');assert.equal(d.createdById,'seller');assert.equal(d.requestedDate,null);assert.equal(of(h,'audit').length,1);assert.equal(of(h,'transaction')[0][1].isolationLevel,'Serializable');
 for(const [opts,input] of [[{product:null},create],[{}, {...create,requestedDate:'2000-01-01'}]]){const x=harness(opts);await assert.rejects(x.service.createStockProductionRequest('seller',input));assert.equal(of(x,'create').length,0);}
});
test('exact replay idempotent, changed or foreign replay rejects',async()=>{
 const h=harness({prior:{id,sku:'FG-01',quantity:250,reason:create.reason,requestedDate:null,createdById:'seller'}});
 assert.deepEqual(await h.service.createStockProductionRequest('seller',create),{id});assert.equal(of(h,'create').length,0);assert.equal(of(h,'audit').length,0);
 await assert.rejects(h.service.createStockProductionRequest('other',create),{statusCode:409});await assert.rejects(h.service.createStockProductionRequest('seller',{...create,quantity:'251'}),{statusCode:409});
});
test('independent approval validates real product, approved standards and exact kit plan; no physical action',async()=>{
 const h=harness();assert.deepEqual(await h.service.reviewStockProductionRequest('reviewer',review),{id});
 assert.deepEqual(of(h,'update')[0][1].where,{id,status:'SUBMITTED',version:1});assert.equal(of(h,'update')[0][1].data.status,'APPROVED');
 assert.deepEqual(of(h,'audit')[0][1].data.details.evidence,{bomId:'bom1',routingId:'route1',plannedKitCount:3});
 assert.equal(of(h,'bom')[0][1].take,2);assert.equal(of(h,'routing')[0][1].where.status,'APPROVED');
});
test('approval rejects missing, ambiguous, invalid materials and route or kit limits before mutation',async()=>{
 for(const opts of [{product:null},{product:{...item,productProfile:null}},{boms:[]},{boms:[bom,bom]},{boms:[{...bom,lines:[{...bom.lines[0],isOptional:true}]}]},{boms:[{...bom,lines:[{...bom.lines[0],quantity:'0'}]}]},{routes:[]},{routes:[route,route]},{routes:[{...route,approvedByUserId:'author'}]},{routes:[{...route,steps:[]}]},{routes:[{...route,steps:[{...route.steps[0],outputUnit:'METER'}]}]},{row:{...current,quantity:2000},boms:[{...bom,lines:Array.from({length:11},(_,i)=>({...bom.lines[0],componentItemId:'raw'+i}))}]}]){
  const h=harness(opts);await assert.rejects(h.service.reviewStockProductionRequest('reviewer',review),{statusCode:409});assert.equal(of(h,'update').length,0);assert.equal(of(h,'audit').length,0);
 }
});
test('rejection needs no technical lookup; stale, self-review and closed cases fail',async()=>{
 const h=harness({product:null});await h.service.reviewStockProductionRequest('reviewer',{...review,action:'REJECTED'});assert.equal(of(h,'item').length,0);assert.equal(of(h,'update')[0][1].data.status,'REJECTED');
 for(const row of [{...current,status:'APPROVED'},{...current,status:'REJECTED'},{...current,version:2}]){const x=harness({row});await assert.rejects(x.service.reviewStockProductionRequest('reviewer',review),{statusCode:409});assert.equal(of(x,'update').length,0);}
 const self=harness();await assert.rejects(self.service.reviewStockProductionRequest('seller',review),{statusCode:403});assert.equal(of(self,'item').length,0);
});
test('CAS conflicts and failed writes stop audit; audit failure propagates',async()=>{
 const h=harness({cas:0});await assert.rejects(h.service.reviewStockProductionRequest('reviewer',review),{statusCode:409});assert.equal(of(h,'audit').length,0);
 for(const code of ['P2002','P2003','P2034']){const x=harness({writeError:{code}});await assert.rejects(x.service.createStockProductionRequest('seller',create),{statusCode:409});assert.equal(of(x,'audit').length,0);}
 const bad=harness({auditError:Error('audit failed')});await assert.rejects(bad.service.createStockProductionRequest('seller',create),/audit failed/);
});
test('bounded list and read-only review controls with independent permissions',async()=>{
 const rows=[current,{...current,id:'other',createdById:'other'},{...current,id:'closed',createdById:'other',status:'APPROVED'}];
 const h=harness({rows});const r=await h.service.readStockProductionRequests('seller','production',{status:'ALL',page:99});assert.equal(r.page,1);assert.deepEqual(r.rows.map(x=>x.canReview),[false,true,false]);assert.equal(r.rows[0].createdById,undefined);assert.equal(of(h,'rows')[0][1].take,25);assert.equal(of(h,'transaction')[0][1].isolationLevel,'RepeatableRead');
 assert.equal(r.rows[2].canRelease,true);
 const linked={...rows[2],workOrder:{id:'wo1',orderNumber:'WO-STOCK-1',status:'RELEASED'}};
 for(const [desk,opts,expected] of [['sales',{rows},false],['production',{rows,deny:['production.stock_production_request.approve']},false],['production',{rows:[linked]},false]]){const x=harness(opts);const list=await x.service.readStockProductionRequests('seller',desk,{status:'ALL',page:1});assert.equal(list.rows.at(-1).canRelease,expected);}
 const no=harness({rows,deny:['production.stock_production_request.review']});assert.ok((await no.service.readStockProductionRequests('other','production',{status:'ALL',page:1})).rows.every(r=>!r.canReview));
 const denied=harness({deny:['items.items.view']});await assert.rejects(denied.service.readStockProductionRequests('actor','sales',{status:'ALL',page:1}),{statusCode:403});assert.equal(of(denied,'count').length,0);
});
test('additive schema, permission migration, protected routes and no operational writer',()=>{
 const migration=read('prisma/migrations/20261205080000_stock_production_requests/migration.sql');assert.match(migration,/CREATE TABLE "StockProductionRequest"/);assert.doesNotMatch(migration,/ALTER TABLE|DROP TABLE|RolePermission|UPDATE "Item"/);assert.match(migration,/BETWEEN 1 AND 2000/);assert.match(read('prisma/schema.prisma'),/model StockProductionRequest \{/);assert.match(read('prisma/seed.ts'),/permission.key.includes\("\.stock_production_request\."\)/);
 const source=read('modules/sales/stock-production-request-service.ts');assert.doesNotMatch(source,/\.(item|bomVersion|routingVersion|workOrder|salesOrder|stockBalance|stockReservation|quotation|materialIssueKit)\.(create|update|delete|upsert)/);
 const nav=read('components/layout/erp-shell.tsx');assert.match(nav,/href: "\/sales\/stock-requests".*"sales.stock_production_request.view"/);assert.match(nav,/href: "\/production\/stock-requests".*"production.stock_production_request.view"/);
 const actions=read('app/(erp)/sales/stock-requests/actions.ts');assert.match(actions,/requirePagePermission\(STOCK_REQUEST_GRANTS.sales.view\)/);assert.match(actions,/requirePagePermission\(STOCK_REQUEST_GRANTS.production.view\)/);
 for(const file of ['app/(erp)/sales/stock-requests/page.tsx','app/(erp)/production/stock-requests/page.tsx','app/(erp)/sales/stock-requests/workspace.tsx','app/(erp)/sales/stock-requests/forms.tsx','app/(erp)/sales/stock-requests/actions.ts','prisma/seed.ts','components/layout/erp-shell.tsx']){const r=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});assert.deepEqual(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);}
});
