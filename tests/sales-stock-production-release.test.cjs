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
const supplyPolicy=load('modules/warehouse/production-supply-policy.ts',{'./stock-availability-policy.ts':stock,'../sales/order-policy.ts':order});
const supply=load('modules/sales/stock-production-supply-policy.ts',{'../warehouse/stock-availability-policy.ts':stock,'../warehouse/production-supply-policy.ts':supplyPolicy,'../warehouse/material-kit-policy.ts':material,'./stock-production-request-policy.ts':policy});
const id='c356e170-a92d-4c36-9fa3-80193a120005';
const current={id,itemId:'item1',sku:'FG-01',productName:'Cable',quantity:250,createdById:'seller',status:'APPROVED',version:2,reviewedById:'reviewer',reviewedAt:new Date('2020-01-01'),workOrder:null,requestedDate:null};
const item={id:'item1',sku:'FG-01',name:'Cable',productProfile:{id:'profile1'}};
const bom={id:'bom1',versionNumber:1,lines:[{componentItemId:'raw1',quantity:'1',wastePercentage:'3',isOptional:false,componentItem:{sku:'RAW',name:'Connector',baseUnit:'PIECE',isActive:true}}]};
const route={id:'route1',versionNumber:1,createdByUserId:'author',approvedByUserId:'approver',approvedAt:new Date('2020-01-01'),steps:[{id:'step1',operationCode:'OP',operationName:'Assembly',sequence:1,workCenterCode:'W1',inputUnit:'PIECE',outputUnit:'PIECE',incomingMultiplier:null,requiresQC:true,independentQcRequired:false,operatorReview:false,qualityPlan:null}]};
const command={id,version:'2',locationId:'loc1',receiverId:'receiver',start:'2099-01-01',end:'2099-01-02',note:'آزادسازی تولید مازاد'};
const approval={actorUserId:'reviewer',details:{from:'SUBMITTED',to:'APPROVED',version:2,evidence:{bomId:'bom1',routingId:'route1',plannedKitCount:3}}};
class MaterialKitError extends Error{constructor(message,statusCode=409){super(message);this.statusCode=statusCode;}}
function harness({deny=[],own=[],row=current,approvals=[approval],product=item,boms=[bom],routes=[route],loc={id:'loc1'},receiver={id:'receiver'},cas=1,kitFailure=0,kitStatus='PREPARED',auditError=false,conflict=false,partial=false,zero=false,supplyFail=false,badHold=false}={}){
 const calls=[],committed=[],lines=[];let pending=[];
 const rec=(name,result)=>async arg=>{calls.push([name,arg]);return result;};
 const tx={materialIssueKitLine:{findMany:async()=>lines},productionSupplyRequest:{create:async arg=>{calls.push(['supply',arg]);if(supplyFail)throw Error('supply failed');pending.push('supply');}},stockProductionRequest:{findUnique:rec('request',row),updateMany:async arg=>{calls.push(['update',arg]);if(cas===1)pending.push('request');return{count:cas};}},auditLog:{findMany:rec('approval',approvals),create:async arg=>{calls.push(['audit',arg]);if(auditError)throw Error('audit failed');pending.push('audit');}},item:{findFirst:rec('item',product)},bomVersion:{findMany:rec('bom',boms)},routingVersion:{findMany:rec('routing',routes)},stockLocation:{findFirst:rec('location',loc),findMany:rec('locations',loc?[{...loc,name:'Warehouse',code:'L1',warehouse:{name:'W'}}]:[])},user:{findFirst:rec('receiver',receiver),findMany:rec('users',receiver?[{...receiver,fullName:'Receiver',username:'receiver'}]:[])},workOrder:{create:async arg=>{calls.push(['workOrder',arg]);if(conflict)throw{code:'P2002'};pending.push('workOrder');return{id:'wo1',orderNumber:arg.data.orderNumber};}}};
 const service=load('modules/sales/stock-production-release-service.ts',{'server-only':{},'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['transaction',opts]);pending=[];try{const result=await fn(tx);committed.push(...pending);return result;}catch(e){pending=[];throw e;}}}},'@/modules/permissions/access-control':{checkPermission:async({permission,userId},client)=>{assert.equal(client,tx);calls.push(['grant',permission,userId]);return{allowed:!deny.includes(permission)&&!deny.includes(userId),scopes:own.includes(permission)?['OWN']:['ALL']};}},'@/modules/warehouse/material-kit-service':{MaterialKitError,prepareKitInTransaction:async(client,input,actor,...rest)=>{assert.equal(client,tx);assert.deepEqual(rest,partial?[{allowIncomplete:true}]:[]);calls.push(['kit',input,actor]);if(input.sequence===kitFailure)throw new MaterialKitError('insufficient stock');pending.push('kit'+input.sequence);const id='kit'+input.sequence,amount=partial?(zero?'0':input.sequence===1?'103':input.sequence===2?'47':'0'):(input.sequence===3?'52':'103');if(amount!=='0')lines.push({kitId:id,itemId:'raw1',batchId:'b1',quantity:amount,reservation:{id:'r'+input.sequence,itemId:'raw1',batchId:'b1',locationId:'loc1',referenceType:'MATERIAL_KIT',referenceId:id,isActive:!badHold,quantity:amount}});return{id,status:partial&&(zero||input.sequence>1)?'WAITING_MATERIALS':kitStatus};}},'./order-policy':order,'./stock-production-request-policy':policy,'./production-release-policy':release,'./stock-production-supply-policy':supply});
 return{service,calls,committed};
}
const of=(h,name)=>h.calls.filter(c=>c[0]===name);
test('strict release command and Tehran date; no alternate fields or modes',()=>{
 assert.equal(policy.parseStockRelease(command,new Date('2026-12-05')).version,2);
 for(const c of [{...command,version:'0'},{...command,id:'bad'},{...command,locationId:'../bad'},{...command,start:'2099-02-29'},{...command,start:'2000-01-01'},{...command,end:'2098-01-01'},{...command,note:'x'},{...command,mode:'PARTIAL'}])assert.throws(()=>policy.parseStockRelease(c,new Date('2026-12-05')));
});
test('all independent global grants precede entity reads in both paths',async()=>{
 for(const key of policy.STOCK_RELEASE_GRANTS)for(const mode of ['deny','own']){const h=harness({[mode]:[key]});await assert.rejects(h.service.releaseStockProduction('actor',command),{statusCode:403});await assert.rejects(h.service.readStockProductionRelease('actor',id),{statusCode:403});assert.equal(of(h,'request').length,0);assert.deepEqual(h.committed,[]);}
});
test('preview reads actual approved needs and eligible options without writes',async()=>{
 const h=harness();const r=await h.service.readStockProductionRelease('actor',id);assert.equal(r.quantity,250);assert.equal(r.kitCount,3);assert.equal(r.needs[0].required,'258');assert.equal(r.locations.length,1);assert.equal(r.receivers.length,1);assert.equal(of(h,'transaction')[0][1].isolationLevel,'RepeatableRead');assert.deepEqual(h.committed,[]);
});
test('approved independent request creates exactly one real work order and all complete kits atomically',async()=>{
 const h=harness();const r=await h.service.releaseStockProduction('actor',command);assert.deepEqual(r,{workOrderId:'wo1',orderNumber:'WO-STOCK-'+id,kitCount:3});const d=of(h,'workOrder')[0][1].data;assert.equal(d.stockProductionRequestId,id);assert.equal(d.salesOrderLineId,undefined);assert.equal(d.status,'RELEASED');assert.equal(d.plannedQuantity,'250');assert.equal(d.bomVersionId,'bom1');assert.equal(d.routingVersionId,'route1');assert.equal(d.plannedStartAt.toISOString(),'2098-12-31T20:30:00.000Z');assert.deepEqual(of(h,'kit').map(c=>c[1].sequence),[1,2,3]);assert.ok(of(h,'kit').every(c=>c[1].workOrderId==='wo1'&&c[1].sourceLocationId==='loc1'&&c[1].receiverUserId==='receiver'));assert.deepEqual(h.committed,['request','workOrder','kit1','kit2','kit3','audit']);assert.equal(of(h,'transaction')[0][1].isolationLevel,'Serializable');
});
test('unapproved, already linked, stale, self release and corrupt historical approval stop before writes',async()=>{
 for(const opts of [{row:{...current,status:'SUBMITTED'}},{row:{...current,workOrder:{id:'old'}}},{row:{...current,version:3}},{row:{...current,createdById:'actor'}},{approvals:[]},{approvals:[approval,approval]},{approvals:[{...approval,actorUserId:'other'}]},{boms:[{...bom,id:'new'}]},{routes:[{...route,id:'new'}]},{product:{...item,name:'Changed'}},{loc:null},{receiver:null},{deny:['receiver']}]){const h=harness(opts);await assert.rejects(h.service.releaseStockProduction('actor',command));assert.equal(of(h,'workOrder').length,0);assert.deepEqual(h.committed,[]);}
});
test('later kit shortage, non-complete status, CAS, uniqueness and audit errors abort the transaction',async()=>{
 for(const opts of [{kitFailure:2},{kitStatus:'WAITING_MATERIALS'},{cas:0},{conflict:true},{auditError:true}]){const h=harness(opts);await assert.rejects(h.service.releaseStockProduction('actor',command));assert.deepEqual(h.committed,[]);}
 const h=harness({kitFailure:2});await assert.rejects(h.service.releaseStockProduction('actor',command),/insufficient stock/);assert.equal(of(h,'kit').length,2);assert.equal(of(h,'audit').length,0);
});
test('additive unique origin, independent permission, server action, existing kit engine and no commercial or physical stock mutations',()=>{
 const migration=read('prisma/migrations/20261205090000_stock_production_release/migration.sql');assert.match(migration,/CREATE UNIQUE INDEX "WorkOrder_stockProductionRequestId_key"/);assert.match(migration,/"stockProductionRequestId" IS NULL OR "salesOrderLineId" IS NULL/);assert.doesNotMatch(migration,/DROP|DELETE FROM|RolePermission/);const s=read('modules/sales/stock-production-release-service.ts');assert.match(s,/prepareKitInTransaction\(tx,/);assert.doesNotMatch(s,/\.(salesOrder|customer|quotation|stockBalance|stockMovement)\.(create|update|delete|upsert)/);const base='app/(erp)/production/stock-requests/[id]/release/';assert.match(read(base+'actions.ts'),/requirePagePermission\("production.stock_production_request.approve"\)/);assert.match(read(base+'page.tsx'),/readStockProductionRelease\(user.id,id\)/);for(const file of [base+'actions.ts',base+'page.tsx',base+'form.tsx','app/(erp)/sales/stock-requests/workspace.tsx','modules/sales/stock-production-release-service.ts']){const r=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file});assert.deepEqual(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);}
});

test('partial stock release reserves actual amounts, creates one linked shortage and never a sale',async()=>{const h=harness({partial:true});await h.service.releaseStockProduction('actor',{...command,mode:'RESERVE_AVAILABLE'});const d=of(h,'supply')[0][1].data;assert.equal(d.stockWorkOrderId,'wo1');assert.equal(d.salesOrderId,undefined);assert.equal(d.requiredQuantity,'258');assert.equal(d.coveredQuantity,'150');assert.equal(d.quantity,'108');assert.equal(d.requiredBy.toISOString(),'2099-01-01T00:00:00.000Z');assert.deepEqual(h.committed,['request','workOrder','kit1','kit2','kit3','supply','audit']);const evidence=of(h,'audit')[0][1].data.details;assert.equal(evidence.needs[0].shortage,'108');assert.equal(evidence.orders[0].workOrderId,'wo1');assert.equal(evidence.preparedKitCount,1);});
test('zero eligible stock records full shortage; errors in holds or supply creation abort all writes',async()=>{const h=harness({partial:true,zero:true});await h.service.releaseStockProduction('actor',{...command,mode:'RESERVE_AVAILABLE'});assert.equal(of(h,'supply')[0][1].data.quantity,'258');for(const opts of [{supplyFail:true},{badHold:true},{kitFailure:2},{auditError:true}]){const x=harness({partial:true,...opts});await assert.rejects(x.service.releaseStockProduction('actor',{...command,mode:'RESERVE_AVAILABLE'}));assert.deepEqual(x.committed,[]);}});
test('full mode creates no supply request and new migration requires exactly one origin',async()=>{const h=harness();await h.service.releaseStockProduction('actor',{...command,mode:'FULL'});assert.equal(of(h,'supply').length,0);const sql=read('prisma/migrations/20261205100000_stock_production_supply/migration.sql');assert.match(sql,/"salesOrderId" IS NOT NULL AND "stockWorkOrderId" IS NULL/);assert.match(sql,/"salesOrderId" IS NULL AND "stockWorkOrderId" IS NOT NULL/);assert.match(sql,/CREATE UNIQUE INDEX "ProductionSupplyRequest_stockWorkOrderId_itemId_key"/);assert.doesNotMatch(sql,/DELETE FROM|DROP TABLE|DROP INDEX/);});
