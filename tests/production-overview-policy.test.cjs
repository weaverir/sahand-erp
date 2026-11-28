const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const load = import(pathToFileURL(path.resolve(__dirname, '../modules/production/production-overview-policy.ts')).href);
const observed = (overrides={}) => ({handoffId:'handoff_a',machineId:'machine_a',machineCode:'M1',machineName:'بافت ۱',routingStepId:'step_a',operationName:'بافت',outputUnit:'METER',standardId:'standard_a',good:'80',expectedGood:'100',eligibleMinutes:60,excludedMinutes:0,reason:null,...overrides});
const material = (kitId, overrides={}) => ({kitId,complete:true,allocations:[{kitLineId:`${kitId}_line`,itemId:'material_a',sku:'WIRE',name:'سیم',unit:'METER',allocated:'10.5'}],uses:[{kitLineId:`${kitId}_line`,consumed:'9',scrap:'1'}],...overrides});
test('pools actual and expected quantities rather than averaging percent rates',async()=>{
 const {summarizeOperationEvidence} = await load;
 const result = summarizeOperationEvidence([observed(),observed({handoffId:'handoff_b',good:'10',expectedGood:'100'})]);
 assert.equal(result.groups[0].attainmentPercentage,45);
 assert.equal(result.groups[0].actualGood,'90');assert.equal(result.groups[0].expectedGood,'200');
});
test('never mixes distinct operation, machine and units',async()=>{
 const {summarizeOperationEvidence} = await load;
 const r=summarizeOperationEvidence([observed(),observed({handoffId:'b',machineId:'m2',machineCode:'M2'}),observed({handoffId:'c',routingStepId:'step_b'}),observed({handoffId:'d',outputUnit:'PIECE',good:'8',expectedGood:'10'})]);
 assert.equal(r.groups.length,4);assert.equal(r.comparisons.length,0);
});
test('incomplete or unbenchmarked observations are not scored and duplicates are ignored',async()=>{
 const {summarizeOperationEvidence} = await load;
 const r=summarizeOperationEvidence([observed({reason:'no standard',standardId:null}),observed({reason:'no standard',standardId:null}),observed({handoffId:'b',standardId:null})]);
 assert.equal(r.totalObserved,2);assert.equal(r.unscoredObserved,2);assert.equal(r.groups[0].attainmentPercentage,null);
});
test('compare machine attainment only for same routing step and >= 3 valid observations per machine',async()=>{
 const {summarizeOperationEvidence}=await load;
 const r=summarizeOperationEvidence(Array.from({length:3},(_,i)=>observed({handoffId:`a${i}`})).concat(Array.from({length:3},(_,i)=>observed({handoffId:`b${i}`,machineId:'machine_b',machineCode:'M2',good:'70'}))));
 assert.equal(r.comparisons.length,1);assert.equal(r.comparisons[0].machines.length,2);
 assert.equal(r.reviewCandidates.length,2);
});
test('fixed-point material amounts reconcile with no decimal drift',async()=>{
 const {summarizeFinishedKitMaterials}=await load;
 const r=summarizeFinishedKitMaterials([material('k1', {uses:[{kitLineId:'k1_line',consumed:'9.25',scrap:'0.75'}]}),material('k2')]);
 assert.equal(r.completed,2); assert.deepEqual([r.rows[0].allocated,r.rows[0].consumed,r.rows[0].scrap,r.rows[0].remaining],['21','18.25','1.75','1']);
});
test('cannot mix kilogram and meter material lines even for same item',async()=>{
 const {summarizeFinishedKitMaterials}=await load;
 const b=material('k2',{allocations:[{kitLineId:'k2_line',itemId:'material_a',sku:'WIRE',name:'سیم',unit:'KILOGRAM',allocated:'2'}],uses:[{kitLineId:'k2_line',consumed:'1',scrap:'0'}]});
 assert.equal(summarizeFinishedKitMaterials([material('k1'),b]).rows.length,2);
});
test('any bad material row excludes the complete kit atomically',async()=>{
 const {summarizeFinishedKitMaterials}=await load;
 const bad=material('bad',{uses:[{kitLineId:'bad_line',consumed:'12',scrap:'0'}]});
 const r=summarizeFinishedKitMaterials([material('good'),bad]);
 assert.equal(r.completed,1);assert.equal(r.excludedInconsistent,1);assert.equal(r.rows[0].allocated,'10.5');
});
test('complete kits without signed material report lines cannot be presented as unused allocation',async()=>{
 const {summarizeFinishedKitMaterials}=await load;
 const r=summarizeFinishedKitMaterials([material('no_evidence',{uses:[]})]);
 assert.equal(r.completed,0); assert.equal(r.excludedInconsistent,1);
});
test('incomplete kits, duplicate kit IDs, unknown kitLine and countable fractions cannot inflate totals',async()=>{
 const {summarizeFinishedKitMaterials}=await load;
 const badCount=material('count',{allocations:[{kitLineId:'count_line',itemId:'x',sku:'X',name:'قطعه',unit:'PIECE',allocated:'10.5'}]});
 const unknown=material('strange',{uses:[{kitLineId:'UNKNOWN',consumed:'1',scrap:'1'}]});
 const r=summarizeFinishedKitMaterials([material('ok'),material('incomplete',{complete:false}),material('ok'),badCount,unknown]);
 assert.equal(r.completed,1);assert.equal(r.excludedIncomplete,1);assert.equal(r.excludedInconsistent,3);
});
test('verified cause categories never combine source type and unit, and duplicates not double counted',async()=>{
 const {summarizeReviewedCauses}=await load;
 const base={sourceType:'MATERIAL',sourceId:'source1',cause:'MACHINE_FAILURE',status:'CONFIRMED',quantity:'0.5',unit:'METER'};
 const r=summarizeReviewedCauses([base,base,{...base,sourceId:'source2',quantity:'0.25'},{...base,sourceId:'source3',sourceType:'OUTPUT',unit:'PIECE',quantity:'2'},{...base,sourceId:'pending',status:'REPORTED'}]);
 assert.equal(r.duplicateSources,1);assert.equal(r.rows.length,2);assert.equal(r.rows.find(x=>x.sourceType==='MATERIAL').quantity,'0.75');
});
test('pure computations never modify source rows',async()=>{
 const {summarizeOperationEvidence,summarizeFinishedKitMaterials,summarizeReviewedCauses}=await load;
 const op=observed();const kit=material('aa');const cases=[{sourceType:'OUTPUT',sourceId:'out',cause:'PROCESS_ERROR',status:'CONFIRMED',quantity:'1',unit:'PIECE'}];
 const original=JSON.stringify([op,kit,cases]);
 summarizeOperationEvidence([op]);summarizeFinishedKitMaterials([kit]);summarizeReviewedCauses(cases);
 assert.equal(JSON.stringify([op,kit,cases]),original);
});
