const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parsePrepareKitInput,getIssuableKit,allocateMaterialBatches,assertIssuableBalance,KIT_CODE_PATTERN} = require('../modules/warehouse/material-kit-policy.ts');
const base={workOrderId:'workorder_123456',orderNumber:'MO-102',status:'RELEASED',plannedQuantity:'250',bomStatus:'APPROVED',materials:[
  {itemId:'item_connector_A',sku:'A',name:'A',unit:'PIECE',perFinishedUnit:'1',wastePercentage:'0'},
  {itemId:'item_connector_C',sku:'C',name:'C',unit:'PIECE',perFinishedUnit:'1',wastePercentage:'0'},
]};
test('strict prepare input rejects injection and wrong kit sequence',()=>{
  const valid={workOrderId:'workorder_123456',sequence:2,receiverUserId:'user_1234567',sourceLocationId:'loc_1234567'};
  assert.deepEqual(parsePrepareKitInput(valid),valid);
  assert.throws(()=>parsePrepareKitInput({...valid,actorUserId:'admin'}));
  assert.throws(()=>parsePrepareKitInput({...valid,sequence:0}));
  assert.throws(()=>parsePrepareKitInput({...valid,sequence:'2'}));
});
test('accepts only released work orders and approved bill of materials',()=>{
  assert.equal(getIssuableKit(base,1).targetFinishedPieces,100);
  assert.equal(getIssuableKit(base,2).targetFinishedPieces,100);
  assert.equal(getIssuableKit(base,3).targetFinishedPieces,50);
  assert.throws(()=>getIssuableKit(base,4));
  assert.throws(()=>getIssuableKit({...base,status:'DRAFT'},1));
  assert.throws(()=>getIssuableKit({...base,bomStatus:'DRAFT'},1));
});
test('measured material demand can be planned; batch allocation fails without a signed certificate',()=>{
  const measured={...base,materials:[...base.materials,{itemId:'meter_roll123',sku:'ROLL',name:'wire',unit:'METER',perFinishedUnit:'1.5',wastePercentage:'0'}]};
  const kit=getIssuableKit(measured,1);
  assert.equal(kit.materials.find(m=>m.unit==='METER').required,'150');
  assert.throws(()=>allocateMaterialBatches('150','METER',[{batchId:'raw',available:'200',reserved:'0',batchApproved:true,active:true}]),/اندازه‌گیری/);
  assert.deepEqual(allocateMaterialBatches('150','METER',[{batchId:'approved',available:'160',reserved:'0',batchApproved:true,active:true,measurementVerified:true}]),[{batchId:'approved',quantity:'150'}]);
});
test('allocates across real approved batches with reservations subtracted',()=>{
  const result=allocateMaterialBatches('100','PIECE',[
    {batchId:'a',available:'75',reserved:'25',batchApproved:true,active:true},
    {batchId:'b',available:'60',reserved:'10',batchApproved:true,active:true},
    {batchId:'c',available:'500',reserved:'0',batchApproved:false,active:true},
  ]);
  assert.deepEqual(result,[{batchId:'a',quantity:'50'},{batchId:'b',quantity:'50'}]);
});
test('fails closed for insufficient, fractional, duplicated or overbooked balances',()=>{
  assert.throws(()=>allocateMaterialBatches('10','METER',[]));
  assert.throws(()=>allocateMaterialBatches('1.5','PIECE',[{batchId:'a',available:'10',reserved:'0',batchApproved:true,active:true}]));
  assert.throws(()=>allocateMaterialBatches('3','PIECE',[{batchId:'a',available:'2',reserved:'0',batchApproved:true,active:true}]));
  assert.throws(()=>allocateMaterialBatches('3','PIECE',[{batchId:'a',available:'10',reserved:'11',batchApproved:true,active:true}]));
  assert.throws(()=>allocateMaterialBatches('15','PIECE',[{batchId:'a',available:'10',reserved:'0',batchApproved:true,active:true},{batchId:'a',available:'10',reserved:'0',batchApproved:true,active:true}]));
});
test('issuing cannot consume stock reserved for other orders',()=>{
  assert.equal(assertIssuableBalance('100','90','50'),'50');
  assert.throws(()=>assertIssuableBalance('90','91','50'));
  assert.throws(()=>assertIssuableBalance('100','40','50'));
});
test('QR code identifies a kit; no password or shared secret is encoded',()=>{
  assert.equal(KIT_CODE_PATTERN.test('KIT-95556666-5555-4444-9999-555555555555'),true);
  assert.equal(KIT_CODE_PATTERN.test('javascript:alert(1)'),false);
});
