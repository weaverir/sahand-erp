// Cross-module policy contract, synthetic evidence only; no DB, network, or writes.
const test=require('node:test'),assert=require('node:assert/strict');
const {decide, summarizeProductionTimeline}=require('../modules/sales/order-policy.ts');
const {assertReleaseState,aggregateKitNeeds,compareNeeds,planWholeKitCoverage}=require('../modules/sales/production-release-policy.ts');
const {verifyPreparedMaterials}=require('../modules/production/aps-material-policy.ts');
const {planKits}=require('../modules/production/aps-policy.ts');
const {summarizeApsOrders}=require('../modules/production/aps-order-policy.ts');
const {buildBaselineEvidence}=require('../modules/production/aps-baseline-policy.ts');
const {checkApsCustody}=require('../modules/production/aps-custody-policy.ts');
const {forecastPreventiveSupply}=require('../modules/warehouse/preventive-mrp-policy.ts');
const {assertFinishedEvidence,assertExactCount,assertQuarantine,assertIndependent}=require('../modules/production/finished-receipt-policy.ts');
const {assessPacking}=require('../modules/warehouse/packing-readiness-policy.ts');
const {allocatePackages}=require('../modules/warehouse/packing-manifest-policy.ts');
const {planDispatch}=require('../modules/warehouse/dispatch-plan-policy.ts');
const {assertDispatchPackages,parseDispatchCommand}=require('../modules/warehouse/dispatch-posting-policy.ts');
const now=new Date('2026-12-02T04:00:00Z'),d=h=>new Date(+now+h*3600000),today='2026-12-02';
const material={itemId:'raw01',sku:'RAW',name:'Raw',unit:'PIECE',perFinishedUnit:'1',wastePercentage:'0'};
const step={id:'step01',sequence:1,name:'Assembly',inputUnit:'PIECE',outputUnit:'PIECE',incomingMultiplier:null,setupMinutes:'0',workCenterCode:'CENTER',qcReady:true,required:true,planExists:true};
const line={id:'line01',itemId:'product01',quantity:'100',unit:'PIECE',active:true,itemType:'FINISHED_GOOD'};
const work={id:'order01',lineId:line.id,itemId:line.itemId,number:'WO-1',quantity:line.quantity,bomVersionId:'bom01',routingVersionId:'route01',status:'RELEASED'};
const release={orders:[{lineId:line.id,orderNumber:work.number,quantity:work.quantity,bomVersionId:work.bomVersionId,routingVersionId:work.routingVersionId}]};
function planning(stock='120',foreign='20'){
 const o={id:work.id,orderNumber:work.number,product:'Cable',productUnit:'PIECE',productActive:true,status:'RELEASED',plannedQuantity:work.quantity,bomStatus:'APPROVED',bomValid:true,materials:[material],legacyRuns:0,kits:[{id:'kit01',sequence:1,target:100,status:'PREPARED'}]};
 const needs=aggregateKitNeeds([{...o,workOrderId:o.id}]);
 const net=compareNeeds(needs.needs,[{itemId:material.itemId,batchId:'rawbatch',verified:stock}],[{itemId:material.itemId,batchId:'rawbatch',quantity:foreign}]);
 const coverage=planWholeKitCoverage(needs.plans,net);
 const kit={id:'kit01',workOrderId:o.id,sequence:1,targetFinishedPieces:100,status:'PREPARED',sourceLocationId:'rawloc',issuedAt:null,issuedByUserId:null,acceptedAt:null,sourceLocation:{isActive:true,warehouse:{isActive:true}},lines:[{id:'rawline',lineNumber:1,itemId:material.itemId,batchId:'rawbatch',reservationId:'rawhold',quantity:needs.needs[0].required}]};
 const hold={id:'rawhold',itemId:material.itemId,batchId:'rawbatch',locationId:'rawloc',referenceType:'MATERIAL_KIT',referenceId:kit.id,isActive:true,quantity:needs.needs[0].required};
 const verified=verifyPreparedMaterials([o],[kit],[{itemId:material.itemId,locationId:'rawloc',batchId:'rawbatch',quantity:stock,batch:{itemId:material.itemId,qualityStatus:'APPROVED'},measurements:[]}],[hold,{...hold,id:'otherhold',referenceId:'otherkit',quantity:foreign}],[]);
 const slot={id:'assignment01',assignmentId:'assignment01',orderId:o.id,stepId:step.id,machineId:'machine01',machine:'Machine',operatorId:'operator01',operator:'Operator',sessionId:'session01',start:d(2),end:d(8),rate:'100',standardId:'rate01',version:1};
 const result=planKits(o.kits.map(k=>({...k,orderId:o.id,orderNumber:o.orderNumber,product:o.product,started:false,received:false,routeValid:true,legacyRuns:0,productUnit:'PIECE',earliest:null,due:d(12),steps:[step]})),[slot],now,d(24),0,verified);
 return {o,kit,net,coverage,verified,result:{...result,orderCoverage:summarizeApsOrders([o],result.kits,verified)}};
}
function execution(good='100'){
 const rejected=String(100-Number(good));
 return {orderStatus:'IN_PROGRESS',routeStatus:'APPROVED',itemType:'FINISHED_GOOD',itemActive:true,legacyRuns:0,steps:[step],stages:[{id:'handoff01',inputUnit:'PIECE',inputQuantity:'100',outputUnit:'PIECE',good,rejected,operator:'operator01',supervisor:'supervisor01',verifier:'supervisor01',sender:'sender01',matchesOrder:true,signed:true,inspection:{released:true,inspectorUserId:'inspect01',proposedGood:good,proposedRejected:rejected,planStepId:step.id}}],material:{status:'ACCEPTED',targetFinishedPieces:100,productUnit:'PIECE',bom:{status:'APPROVED',matchesProduct:true,lines:[{itemId:material.itemId,unit:'PIECE',quantity:'1',wastePercentage:'0',optional:false}]},route:{matchesProduct:true,steps:[step]},lines:[{id:'rawline',itemId:material.itemId,batchId:'rawbatch',batchItemId:material.itemId,unit:'PIECE',quantity:'100'}],stages:[{id:'handoff01',routingStepId:step.id,sequence:1,status:'VERIFIED',outputUnit:'PIECE',good,rejected,acceptedBy:'operator01',submittedBy:'operator01',verifiedBy:'supervisor01',operatorId:'operator01',supervisorId:'supervisor01',reports:[{id:'report01',revision:1,status:'VERIFIED',reporter:'operator01',reviewer:'supervisor01',reviewed:true,lines:[{kitLineId:'rawline',consumed:good,scrap:rejected,observed:'0'}]}]}],returns:[]}};
}
function receipt(good='100',approved=true){
 const out=assertFinishedEvidence(execution(good));assertIndependent('warehouse01',out.productionActors);assertExactCount(out.quantity,good);
 const r={id:'receipt01',kitId:'kit01',workOrderId:work.id,itemId:line.itemId,batchId:'fgbatch',locationId:'fgloc',quantity:out.quantity,status:approved?'APPROVED':'RECEIVED',kitStatus:'ACCEPTED',kitTarget:100,requester:out.operator,receiver:'warehouse01',inspector:approved?'warehouseqc':null,receivedAt:d(4),inspectedAt:approved?d(5):null,handoffKitId:'kit01',handoffStatus:'VERIFIED',handoffUnit:'PIECE',handoffGood:out.quantity};
 const balance={id:'fgbalance',itemId:line.itemId,batchId:r.batchId,locationId:r.locationId,status:'QUARANTINE',quantity:out.quantity};
 const movement={id:'fgmove',itemId:line.itemId,batchId:r.batchId,sourceLocationId:null,destinationLocationId:r.locationId,movementType:'PRODUCTION_OUTPUT',quantity:out.quantity,status:'POSTED',postedAt:d(4),referenceType:'ProductionFinishedReceipt',referenceId:r.id};
 assert.equal(assertQuarantine({itemId:line.itemId,batchId:r.batchId,locationId:r.locationId,receiptId:r.id,quantity:r.quantity,batchItemId:line.itemId,batchStatus:'PENDING',reservations:0,otherSources:0,balances:[balance],movements:[movement]}),balance.id);
 const batch={id:r.batchId,itemId:line.itemId,batchNumber:r.batchId,qualityStatus:approved?'APPROVED':'PENDING',expiryDate:null,balances:[{...balance,status:approved?'AVAILABLE':'QUARANTINE'}],movements:[{...movement,postedAt:movement.postedAt.toISOString()}],reservations:[],locations:[{id:r.locationId,active:true,name:'Warehouse'}]};
 return {r,batch,input:{lines:[line],works:[{...work,status:'COMPLETED'}],evidence:release,holds:[],receipts:[r],batches:[batch],now:d(6)}};
}
test('shared order from independent sales approval through BOM, reservation, APS and QR admission to commercial timeline',()=>{
 const state={stage:'SALES_PENDING',revision:1,createdByUserId:'creator',salesActorId:null};
 const command={action:'SALES_APPROVE',orderId:'sale01',revision:1,note:'approved',start:null,delivery:null};
 assert.equal(decide('sales',state,command,'sales01',today),'PRODUCTION_PENDING');
 const proposed={...state,stage:'PRODUCTION_PENDING',revision:2,salesActorId:'sales01'};
 assert.equal(decide('production',proposed,{...command,action:'PROPOSE',revision:2,start:today,delivery:today},'planner01',today),'SCHEDULE_PROPOSED');
 assert.doesNotThrow(()=>assertReleaseState({...proposed,stage:'SCHEDULE_PROPOSED',revision:3,status:'CONFIRMED',released:false,start:today,delivery:today},'planner01',today));
 const p=planning();assert.equal(p.coverage.prepared,1);assert.deepEqual([...p.verified],['kit01']);
 const e=buildBaselineEvidence(work.id,p.result,'reserved',1,0,now);assert.equal(e.state,'CONDITIONAL_SCENARIO');
 const baseline={id:'baseline01',workOrderId:work.id,evidence:e,firstAt:new Date(e.first),finishAt:new Date(e.finish),approvedAt:now,revokedAt:null};
 const commercial={id:work.id,orderNumber:work.number,salesOrderLineId:line.id,plannedQuantity:work.quantity,status:'RELEASED',itemId:line.itemId,bomVersionId:work.bomVersionId,routingVersionId:work.routingVersionId,apsBaselines:[baseline]};
 assert.equal(summarizeProductionTimeline(release,[line],[commercial],'CONFIRMED',now).plannedFinish,e.finish);
 const op=e.operations[0],req={orderId:work.id,kitId:p.kit.id,stepId:step.id,assignmentId:op.assignmentId,machineId:op.machineId,operatorId:op.operatorId,sessionId:op.sessionId,sessionStart:d(2),sessionEnd:d(8),kitSequence:1,target:100,now:d(2),action:'ACCEPT'};
 assert.equal(checkApsCustody([baseline],req).approved.baselineId,baseline.id);assert.throws(()=>checkApsCustody([baseline],{...req,operatorId:'foreign'}));
 assert.equal(summarizeProductionTimeline(release,[line],[commercial],'CONFIRMED',d(3)).plannedFinish,null);
});
test('same BOM demand and prior holds prevent duplicate allocation; MRP warns and APS withholds approval',()=>{
 const p=planning('110','20');assert.equal(p.net[0].shortage,'10');assert.equal(p.coverage.prepared,0);assert.equal(p.verified.size,0);assert.equal(p.result.planned,0);
 assert.throws(()=>buildBaselineEvidence(work.id,p.result,'reserved',1,0,now));
 const mrp=forecastPreventiveSupply({profile:{itemId:material.itemId,locationId:'rawloc',unit:'PIECE',safetyStock:'0',bufferDays:1,tiers:[{maxQuantity:'100',leadDays:2}]},today,horizonDays:14,freeVerified:p.net[0].free,demands:[{id:'demand01',orderId:work.id,day:today,outstanding:p.net[0].required}],receipts:[]});
 assert.equal(mrp.suggestedQuantity,'10');assert.equal(mrp.status,'STOP_RISK');assert.deepEqual(mrp.affectedOrderIds,[work.id]);
});
test('same kit verified output, quarantine, independent QC, full packaging and exact dispatch debit',()=>{
 const f=receipt();const snapshot=structuredClone(f.input),cover=assessPacking(f.input);assert.equal(cover.status,'COVERED_FOR_REVIEW');assert.equal(cover.rows[0].proposed,'100');
 const [a]=allocatePackages(cover,[{lineId:line.id,batchId:f.r.batchId,locationId:f.r.locationId,quantity:cover.rows[0].proposed}]);
 const p={...a,id:'pack01',sequence:1,salesOrderLineId:a.lineId,producedReservationId:'packhold'};
 const hold={id:'packhold',itemId:a.itemId,batchId:a.batchId,locationId:a.locationId,quantity:a.producedQuantity,isActive:true,referenceType:'PACKING_PACKAGE',referenceId:p.id};
 const b={...f.batch,batchId:f.batch.id,unit:'PIECE',reservations:[hold]};
 const positions=planDispatch([p],[hold],[b],d(6));assert.equal(positions[0].after,'0');assert.deepEqual(assertDispatchPackages([p],positions,['PACK-pack01']),['packhold']);
 assert.throws(()=>parseDispatchCommand({order:'SO-1',manifestId:'manifest01',observedCodes:['PACK-pack01'],physicallyDispatched:false,note:'test only'}));
 assert.deepEqual(f.input,snapshot); // planning/packing/debit calculations did not write stock
});
for(const [label,good,approved] of [['pending quality','100',false],['actual output short','90',true]])test(label+' cannot become whole-order dispatch coverage',()=>{const f=receipt(good,approved),c=assessPacking(f.input);assert.equal(c.status,'REVIEW_REQUIRED');assert.equal(c.rows[0].shortage,approved?'10':'100');assert.throws(()=>allocatePackages(c,[{lineId:line.id,batchId:f.r.batchId,locationId:f.r.locationId,quantity:'100'}]));});
