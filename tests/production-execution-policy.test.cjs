const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = path.resolve(__dirname, '../modules/production/execution-policy.ts');
let policy;
test.before(async () => {policy = await import('file://' + base.replace(/\\/g,'/'));});
const id = 'cm123456abcdef';
test('machine codes normalized while refusing invalid and unexpected keys',()=>{
  const machine=policy.parseMachine({code:'braid-01',name:'Machine one',workCenterCode:'braid'});
  assert.equal(machine.code,'BRAID-01');assert.equal(machine.workCenterCode,'BRAID');
  assert.throws(()=>policy.parseMachine({...machine,admin:true}));
  assert.throws(()=>policy.parseMachine({code:'a',name:'X',workCenterCode:'BRAID'}));
});
test('shift session validates offset timestamps, date, and 16-hour upper bound',()=>{
  const session=policy.parseSession({workOrderId:id,workShiftId:id,supervisorUserId:id,workDate:'2026-11-25',startsAt:'2026-11-25T07:00:00+03:30',endsAt:'2026-11-25T15:00:00+03:30'});
  assert.equal(session.workDate.toISOString().slice(0,10),'2026-11-25');
  assert.throws(()=>policy.parseSession({workOrderId:id,workShiftId:id,supervisorUserId:id,workDate:'2026-11-25',startsAt:'2026-11-25T07:00:00',endsAt:'2026-11-25T15:00:00'}));
});
test('piece/count quantity rejects fraction, negative and exponents',()=>{
  assert.equal(policy.parseQuantity('100','PIECE'),1000000n);
  assert.throws(()=>policy.parseQuantity('2.5','PIECE'));
  assert.throws(()=>policy.parseQuantity('2e3','METER'));
  assert.throws(()=>policy.parseQuantity('-1','PIECE'));
  assert.equal(policy.printQuantity(policy.parseQuantity('9.1234','METER')),'9.1234');
});
test('handoff payload cannot silently change units or metadata',()=>{
  const input=policy.parseHandoff({kitId:id,routingStepId:id,assignmentId:id,inputUnit:'METER',outputUnit:'METER',inputQuantity:'110.25'});
  assert.equal(input.inputQuantity,'110.25');
  assert.throws(()=>policy.parseHandoff({kitId:id,routingStepId:id,assignmentId:id,inputUnit:'PIECE',outputUnit:'METER',inputQuantity:'10.2'}));
  assert.throws(()=>policy.parseHandoff({kitId:id,routingStepId:id,assignmentId:id,inputUnit:'METER',outputUnit:'PIECE',inputQuantity:'110.25',quantityOverride:5}));
});
test('submit validates QR and rejects more good+scrap than input for same unit',()=>{
 const qr='STN-12345678-1234-1234-1234-123456789abc';
 assert.equal(policy.parseSubmit({qrCode:qr,goodQuantity:'97',rejectedQuantity:'3'},'PIECE','PIECE','100').goodQuantity,'97');
 assert.throws(()=>policy.parseSubmit({qrCode:qr,goodQuantity:'101',rejectedQuantity:'0'},'PIECE','PIECE','100'));
 assert.throws(()=>policy.parseSubmit({qrCode:'KIT-123',goodQuantity:'97',rejectedQuantity:'3'},'PIECE','PIECE','100'));
});
test('only manager-confirmed machine downtime excludes eligible operator minutes, with union',()=>{
 const start='2026-11-25T07:00:00Z', end='2026-11-25T15:00:00Z';
 const d=(a,b,status,reason)=>({startsAt:`2026-11-25T${a}:00Z`,endsAt:`2026-11-25T${b}:00Z`,status,reason});
 const result=policy.productiveTime(start,end,[
  d('08:00','09:00','CONFIRMED','MACHINE_FAILURE'),
  d('08:30','09:30','CONFIRMED','POWER_OUTAGE'),
  d('10:00','11:00','REPORTED','MACHINE_FAILURE'),
  d('11:00','12:00','CONFIRMED','OPERATOR_RELATED'),
 ]);
 assert.equal(result.scheduledMinutes,480);
 assert.equal(result.excludedMachineMinutes,90);
 assert.equal(result.eligibleMinutes,390);
});
test('unverified and operator-related downtime are never excluded',()=>{
 const t=policy.productiveTime('2026-11-25T07:00:00Z','2026-11-25T08:00:00Z',[{startsAt:'2026-11-25T07:00:00Z',endsAt:'2026-11-25T08:00:00Z',status:'REPORTED',reason:'MACHINE_FAILURE'},{startsAt:'2026-11-25T07:00:00Z',endsAt:'2026-11-25T08:00:00Z',status:'CONFIRMED',reason:'OPERATOR_RELATED'}]);
 assert.equal(t.eligibleMinutes,60);
});
test('downtime cannot be zero duration',()=>{
 assert.throws(()=>policy.parseDowntime({assignmentId:id,reason:'MACHINE_FAILURE',startsAt:'2026-11-25T07:00:00Z',endsAt:'2026-11-25T07:00:00Z',notes:'broken'}));
});
