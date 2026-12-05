const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
function load(file,imports={}){
 const result=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});
 assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
 const loaded={exports:{}};
 new Function('require','module','exports',result.outputText)(key=>{assert.ok(Object.hasOwn(imports,key),key);return imports[key];},loaded,loaded.exports);
 return loaded.exports;
}
const policy=load('modules/sales/product-request-policy.ts');
const catalog=load('modules/sales/product-catalog-policy.ts');
const id='c356e170-a92d-4c36-9fa3-80193a120005';
const create={id,title:'  کابل جدید  ',specification:'طول یک متر و کانکتور تایپ سی',targetSku:''};
const review={id,version:'1',action:'COMPLETED',reason:'تأیید بررسی فنی',resolvedSku:'FG-01'};
const current={id,createdById:'seller',status:'SUBMITTED',version:1,targetItemId:null};
const ready={id:'item1',productProfile:{bomVersions:[{id:'bom1',lines:[{isOptional:false}]}],routingVersions:[{id:'route1',_count:{steps:2}}]}};
function harness({deny=[],own=[],previous=null,row=current,item=ready,cas=1,auditError=null,writeError=null,rows=[]}={}){
 const calls=[];
 const rec=(name,result)=>async arg=>{calls.push([name,arg]);return result;};
 const tx={productDefinitionRequest:{count:rec('count',rows.length),findMany:rec('rows',rows),findUnique:async arg=>{calls.push(['lookup',arg]);return arg.select.specification?previous:row;},create:async arg=>{calls.push(['create',arg]);if(writeError)throw writeError;return{id};},updateMany:rec('update',{count:cas})},item:{findFirst:rec('item',item)},auditLog:{create:async arg=>{calls.push(['audit',arg]);if(auditError)throw auditError;}}};
 const service=load('modules/sales/product-request-service.ts',{'server-only':{},'@/libs/prisma':{prisma:{$transaction:async (fn,opts)=>{calls.push(['transaction',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async({permission},client)=>{assert.equal(client,tx);calls.push(['grant',permission]);return{allowed:!deny.includes(permission),scopes:own.includes(permission)?['OWN']:['ALL']};}},'./product-request-policy':policy,'./product-catalog-policy':catalog});
 return{calls,service};
}
const callsOf=(h,name)=>h.calls.filter(c=>c[0]===name);
test('strict create, review and list parsing',()=>{
 assert.equal(policy.parseProductRequest(create).title,'کابل جدید');assert.equal(policy.parseProductRequest(create).targetSku,null);
 assert.equal(policy.parseRequestReview(review).version,1);assert.deepEqual(policy.parseProductRequestQuery({}),{status:'ALL',page:1});
 for(const c of [{...create,id:'bad'},{...create,title:'xx'},{...create,specification:'x'.repeat(3001)},{...create,targetSku:['FG']},{...create,extra:1}])assert.throws(()=>policy.parseProductRequest(c));
 for(const c of [{...review,version:'0'},{...review,action:'SUBMITTED'},{...review,resolvedSku:''},{...review,action:'REJECTED'},{...review,reason:' '},{...review,version:'1.2'}])assert.throws(()=>policy.parseRequestReview(c));
 for(const q of [{page:'0'},{status:['ALL']},{status:'DONE'},{other:'x'}])assert.throws(()=>policy.parseProductRequestQuery(q));
});
test('independent all-scope read and write grants stop before request or item reads',async()=>{
 for(const [desk,method,raw] of [['sales','createProductRequest',create],['production','reviewProductRequest',review]])for(const key of [policy.REQUEST_GRANTS[desk].base,policy.REQUEST_GRANTS[desk].view,policy.REQUEST_GRANTS[desk].write,'items.items.view'])for(const kind of ['deny','own']){
  const h=harness({[kind]:[key]});await assert.rejects(h.service[method]('actor',raw),{statusCode:403});assert.ok(h.calls.every(c=>['grant','transaction'].includes(c[0])));
 }
});
test('bounded list hides review from author and read-only users; denial before any read',async()=>{
 const sample=[{...current,title:'test'},{...current,id:'x',createdById:'other'}];
 const h=harness({rows:sample});const r=await h.service.readProductRequests('seller','production',{status:'SUBMITTED',page:20});assert.equal(r.page,1);assert.equal(r.rows[0].canReview,false);assert.equal(r.rows[1].canReview,true);assert.equal(r.rows[0].createdById,undefined);assert.equal(callsOf(h,'rows')[0][1].take,25);assert.equal(callsOf(h,'rows')[0][1].where.status,'SUBMITTED');assert.equal(callsOf(h,'transaction')[0][1].isolationLevel,'RepeatableRead');
 const no=harness({rows:sample,deny:['production.product_request.review']});assert.ok((await no.service.readProductRequests('actor','production',{status:'ALL',page:1})).rows.every(r=>!r.canReview));
 const denied=harness({deny:['items.items.view']});await assert.rejects(denied.service.readProductRequests('actor','sales',{status:'ALL',page:1}),{statusCode:403});assert.equal(callsOf(denied,'count').length,0);
});
test('create only request and audit, optional target must be an active finished good',async()=>{
 const h=harness();assert.deepEqual(await h.service.createProductRequest('seller',create),{id});assert.equal(callsOf(h,'item').length,0);assert.equal(callsOf(h,'create')[0][1].data.createdById,'seller');assert.equal(callsOf(h,'audit').length,1);assert.equal(callsOf(h,'transaction')[0][1].isolationLevel,'Serializable');
 const target=harness();await target.service.createProductRequest('seller',{...create,targetSku:'FG-01'});assert.deepEqual(callsOf(target,'item')[0][1].where,{sku:'FG-01',isActive:true,itemType:'FINISHED_GOOD'});assert.equal(callsOf(target,'create')[0][1].data.targetItemId,'item1');
 const missing=harness({item:null});await assert.rejects(missing.service.createProductRequest('seller',{...create,targetSku:'FG-01'}),{statusCode:404});assert.equal(callsOf(missing,'create').length,0);
});
test('identical retry is idempotent and changed or foreign replay is rejected',async()=>{
 const previous={id,createdById:'seller',title:policy.parseProductRequest(create).title,specification:create.specification,targetSku:null};const h=harness({previous});await h.service.createProductRequest('seller',create);assert.equal(callsOf(h,'create').length,0);assert.equal(callsOf(h,'audit').length,0);await assert.rejects(h.service.createProductRequest('other',create),{statusCode:409});await assert.rejects(h.service.createProductRequest('seller',{...create,title:'another'}),{statusCode:409});
});
test('review records independent decision and version CAS; completion stores BOM/routing evidence in audit',async()=>{
 const h=harness();await h.service.reviewProductRequest('reviewer',review);const u=callsOf(h,'update')[0][1];assert.deepEqual(u.where,{id,version:1,status:'SUBMITTED'});assert.equal(u.data.resolvedItemId,'item1');assert.equal(u.data.reviewedById,'reviewer');assert.deepEqual(u.data.version,{increment:1});const audit=callsOf(h,'audit')[0][1].data.details;assert.equal(audit.bomId,'bom1');assert.equal(audit.routingId,'route1');assert.equal(callsOf(h,'item')[0][1].select.productProfile.select.bomVersions.take,2);assert.equal(callsOf(h,'item')[0][1].select.productProfile.select.routingVersions.where.status,'APPROVED');
});
test('incomplete ambiguous invalid or wrong item can never complete',async()=>{
 for(const item of [null,{id:'item1',productProfile:null},{...ready,productProfile:{...ready.productProfile,bomVersions:[]}},{...ready,productProfile:{...ready.productProfile,bomVersions:[...ready.productProfile.bomVersions,...ready.productProfile.bomVersions]}},{...ready,productProfile:{...ready.productProfile,bomVersions:[{id:'b',lines:[{isOptional:true}]}]}},{...ready,productProfile:{...ready.productProfile,routingVersions:[{id:'r',_count:{steps:0}}]}}]){const h=harness({item});await assert.rejects(h.service.reviewProductRequest('reviewer',review),{statusCode:409});assert.equal(callsOf(h,'update').length,0);assert.equal(callsOf(h,'audit').length,0);}
 const h=harness({row:{...current,targetItemId:'other'}});await assert.rejects(h.service.reviewProductRequest('reviewer',review),{statusCode:409});assert.equal(callsOf(h,'update').length,0);
});
test('review or rejection needs no product lookup, closed and stale transitions are refused',async()=>{
 for(const action of ['IN_REVIEW','REJECTED']){const h=harness();await h.service.reviewProductRequest('reviewer',{...review,action,resolvedSku:''});assert.equal(callsOf(h,'item').length,0);assert.equal(callsOf(h,'update')[0][1].data.status,action);}
 for(const row of [{...current,status:'COMPLETED'},{...current,status:'REJECTED'},{...current,version:2}]){const h=harness({row});await assert.rejects(h.service.reviewProductRequest('reviewer',review),{statusCode:409});assert.equal(callsOf(h,'update').length,0);}
 const self=harness();await assert.rejects(self.service.reviewProductRequest('seller',review),{statusCode:403});assert.equal(callsOf(self,'item').length,0);
});
test('CAS conflicts and failed writes stop audit; audit failure propagates through transaction',async()=>{
 const h=harness({cas:0});await assert.rejects(h.service.reviewProductRequest('reviewer',review),{statusCode:409});assert.equal(callsOf(h,'audit').length,0);
 for(const code of ['P2002','P2003','P2034']){const x=harness({writeError:{code}});await assert.rejects(x.service.createProductRequest('seller',create),{statusCode:409});assert.equal(callsOf(x,'audit').length,0);}
 const bad=harness({auditError:Error('audit failed')});await assert.rejects(bad.service.createProductRequest('seller',create),/audit failed/);
});
test('additive schema and permission migration; no item or production mutations; server guard and syntax',()=>{
 const migration=read('prisma/migrations/20261203120000_product_definition_requests/migration.sql');assert.match(migration,/CREATE TABLE "ProductDefinitionRequest"/);assert.doesNotMatch(migration,/ALTER TABLE|DROP TABLE|UPDATE "Item"|RolePermission/);assert.match(migration,/product_request/);assert.match(read('prisma/schema.prisma'),/model ProductDefinitionRequest \{/);assert.match(read('prisma/seed.ts'),/permission.key.includes\("\.product_request\."\)/);
 const service=read('modules/sales/product-request-service.ts');assert.doesNotMatch(service,/\.(item|bomVersion|routingVersion|workOrder|salesOrder|stockBalance|stockReservation)\.(create|update|delete|upsert)/);
 const nav=read('components/layout/erp-shell.tsx');assert.match(nav,/href: "\/sales\/product-requests".*"sales.product_request.view"/);assert.match(nav,/href: "\/production\/product-requests".*"production.product_request.view"/);
 const actions=read('app/(erp)/sales/product-requests/actions.ts');assert.match(actions,/requirePagePermission\(REQUEST_GRANTS.sales.view\)/);assert.match(actions,/requirePagePermission\(REQUEST_GRANTS.production.view\)/);
 for(const file of ['app/(erp)/sales/product-requests/page.tsx','app/(erp)/production/product-requests/page.tsx','app/(erp)/sales/product-requests/workspace.tsx','app/(erp)/sales/product-requests/forms.tsx','app/(erp)/sales/product-requests/actions.ts','prisma/seed.ts','components/layout/erp-shell.tsx']){const result=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);}
});
