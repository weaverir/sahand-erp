const test=require('node:test');const assert=require('node:assert/strict');
const {verifyPreparedMaterials}=require('../modules/production/aps-material-policy.ts');
const {planKits,parseApsQuery}=require('../modules/production/aps-policy.ts');
const {summarizeApsOrders}=require('../modules/production/aps-order-policy.ts');
const fixture=(unit='PIECE')=>{
  const orders=[{id:'order01',orderNumber:'WO1',product:'Cable',productUnit:'PIECE',productActive:true,status:'RELEASED',plannedQuantity:'100',bomStatus:'APPROVED',bomValid:true,materials:[{itemId:'raw01',sku:'RAW',name:'Raw',unit,perFinishedUnit:'1',wastePercentage:'5'}],legacyRuns:0,kits:[{id:'kit01',sequence:1,target:100,status:'PREPARED'}]}];
  const kits=[{id:'kit01',workOrderId:'order01',sequence:1,targetFinishedPieces:100,status:'PREPARED',sourceLocationId:'loc01',issuedAt:null,issuedByUserId:null,acceptedAt:null,sourceLocation:{isActive:true,warehouse:{isActive:true}},lines:[{id:'line01',lineNumber:1,itemId:'raw01',batchId:'batch01',reservationId:'hold01',quantity:'105'}]}];
  const balances=[{itemId:'raw01',locationId:'loc01',batchId:'batch01',quantity:'120',batch:{itemId:'raw01',qualityStatus:'APPROVED'},measurements:unit==='METER'?[{status:'APPROVED',verifiedRemaining:'110',unverifiedBookQuantity:'10'}]:[]}];
  const holds=[{id:'hold01',itemId:'raw01',batchId:'batch01',locationId:'loc01',referenceType:'MATERIAL_KIT',referenceId:'kit01',isActive:true,quantity:'105'}];
  return {orders,kits,balances,holds,moves:[]};
};
const verified=f=>verifyPreparedMaterials(f.orders,f.kits,f.balances,f.holds,f.moves);
test('exact prepared reservation is valid, immutable and does not imply issue',()=>{const f=fixture(),before=JSON.stringify(f);assert.deepEqual([...verified(f)],['kit01']);assert.equal(JSON.stringify(f),before);});
test('valid measured remaining certificate covers actual holds',()=>assert.equal(verified(fixture('METER')).size,1));
for(const [name,mutate] of [
  ['short reservation',f=>{f.kits[0].lines[0].quantity='104';f.holds[0].quantity='104';}],
  ['over reservation',f=>{f.kits[0].lines[0].quantity='106';f.holds[0].quantity='106';}],
  ['missing hold',f=>f.holds=[]],['inactive hold',f=>f.holds[0].isActive=false],
  ['foreign hold',f=>f.holds[0].referenceId='other'],['wrong reference type',f=>f.holds[0].referenceType='SALES_ORDER'],
  ['wrong location',f=>f.holds[0].locationId='other'],['wrong batch',f=>f.holds[0].batchId='other'],
  ['mismatch quantity',f=>f.holds[0].quantity='106'],['wrong item',f=>f.holds[0].itemId='other'],
  ['unbatched other hold',f=>f.holds.push({...f.holds[0],id:'hold02',referenceId:'other',batchId:null,quantity:'1'})],
  ['overbooked by another order',f=>f.holds.push({...f.holds[0],id:'hold02',referenceId:'other',quantity:'16'})],
  ['orphan own hold at another location',f=>f.holds.push({...f.holds[0],id:'hold02',locationId:'other',quantity:'1'})],
  ['wrong line number',f=>f.kits[0].lines[0].lineNumber=2],['duplicate line',f=>f.kits[0].lines.push({...f.kits[0].lines[0],lineNumber:2})],
  ['fractional count',f=>f.holds[0].quantity='105.5'],['inactive warehouse',f=>f.kits[0].sourceLocation.warehouse.isActive=false],
  ['inactive location',f=>f.kits[0].sourceLocation.isActive=false],['rejected batch',f=>f.balances[0].batch.qualityStatus='REJECTED'],
  ['foreign batch item',f=>f.balances[0].batch.itemId='other'],['duplicate stock',f=>f.balances.push({...f.balances[0]})],
  ['movement exists',f=>f.moves.push('kit01')],['already issued',f=>f.kits[0].issuedAt=new Date()],
  ['waiting materials',f=>f.kits[0].status='WAITING_MATERIALS'],['BOM invalid',f=>f.orders[0].bomValid=false],
  ['wrong target',f=>f.kits[0].targetFinishedPieces=99],['missing BOM material',f=>f.orders[0].materials.push({...f.orders[0].materials[0],itemId:'raw02'})],
  ['wrong source sequence',f=>f.kits[0].sequence=2],['paused order',f=>f.orders[0].status='PAUSED']
])test('invalid evidence: '+name,()=>{const f=fixture();mutate(f);assert.equal(verified(f).size,0);});
for(const [name,mutate] of [['missing',f=>f.balances[0].measurements=[]],['stale',f=>f.balances[0].quantity='121'],['insufficient',f=>{f.balances[0].measurements[0].verifiedRemaining='104';f.balances[0].measurements[0].unverifiedBookQuantity='16';}],['duplicate',f=>f.balances[0].measurements.push({...f.balances[0].measurements[0]})]])test('measured certificate '+name+' blocks readiness',()=>{const f=fixture('METER');mutate(f);assert.equal(verified(f).size,0);});
test('multiple actual reservations for one batch are counted once each',()=>{const f=fixture();f.holds[0].quantity='50';f.kits[0].lines[0].quantity='50';f.holds.push({...f.holds[0],id:'hold02',quantity:'55'});f.kits[0].lines.push({...f.kits[0].lines[0],id:'line02',reservationId:'hold02',lineNumber:2,quantity:'55'});assert.equal(verified(f).size,1);});
test('two competing prepared kits cannot both consume one insufficient batch',()=>{const f=fixture();const second={...f.kits[0],id:'kit02',workOrderId:'order02',lines:[{...f.kits[0].lines[0],id:'line02',reservationId:'hold02'}]};f.kits.push(second);f.orders.push({...f.orders[0],id:'order02',kits:[{...f.orders[0].kits[0],id:'kit02'}]});f.holds.push({...f.holds[0],id:'hold02',referenceId:'kit02'});assert.equal(verified(f).size,0);});
test('bounded inputs fail closed',()=>{const f=fixture();f.holds=Array.from({length:5001},(_,i)=>({...f.holds[0],id:String(i)}));assert.throws(()=>verified(f),{statusCode:422});});
const now=new Date('2026-11-25T06:00:00Z'),end=new Date('2026-11-25T18:00:00Z');
const scenario=(f,status='PREPARED',ids)=>planKits([{...f.orders[0].kits[0],status,orderId:'order01',orderNumber:'WO1',product:'Cable',started:false,received:false,routeValid:true,legacyRuns:0,productUnit:'PIECE',earliest:null,due:end,steps:[{id:'step01',sequence:1,name:'Assembly',inputUnit:'PIECE',outputUnit:'PIECE',incomingMultiplier:null,setupMinutes:'0',workCenterCode:'CENTER',qcReady:true}]}],[{id:'booking01',orderId:'order01',stepId:'step01',machineId:'machine01',machine:'Machine',operatorId:'operator01',operator:'Operator',sessionId:'session01',start:now,end,rate:'100',standardId:'rate01',version:1}],now,end,0,ids);
test('legacy mode remains accepted-only; explicit evidence produces conditional whole order',()=>{const f=fixture();assert.equal(scenario(f).planned,0);const ids=verified(f),r=scenario(f,'PREPARED',ids);assert.equal(r.planned,1);assert.equal(r.kits[0].status,'PREPARED');const summary=summarizeApsOrders(f.orders,r.kits,ids)[0];assert.equal(summary.state,'CONDITIONAL_SCENARIO');assert.equal(summary.finish,'2026-11-25T07:00:00.000Z');assert.equal(summary.counts.accepted,0);assert.equal(summary.counts.prepared,1);});
test('unverified reservation has no proposed finish',()=>{const f=fixture(),ids=new Set(),r=scenario(f,'PREPARED',ids);assert.equal(r.kits[0].reason,'RESERVATION_UNVERIFIED');assert.equal(summarizeApsOrders(f.orders,r.kits,ids)[0].finish,null);});
test('evidence cannot grant eligibility to issued or waiting status',()=>{const f=fixture();for(const status of ['WAITING_MATERIALS','ISSUED','CANCELLED'])assert.equal(scenario(f,status,verified(f)).planned,0);});
test('explicit reserved scope is bounded and no duplicate keys',()=>{assert.equal(parseApsQuery(new URLSearchParams('scope=reserved'),now).scope,'reserved');assert.throws(()=>parseApsQuery(new URLSearchParams('scope=reserved&scope=orders'),now),{statusCode:400});});
