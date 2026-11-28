const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
let policy;
test.before(async () => { policy = await import('file://' + path.join(__dirname,'../modules/production/routing-policy.ts')); });
const id = 'profile12345';
const mk = (operationCode, inputUnit, outputUnit, incomingMultiplier=null) => ({
  operationCode,operationName:'مرحله '+operationCode,workCenterCode:'WC-01',inputUnit,outputUnit,incomingMultiplier,requiresQC:false,instructions:'',
});
const draft = steps => ({productProfileId:id,notes:'تست',steps});
test('version draft preserves order and declared units, without inferred conversions', () => {
  const v=policy.parseRoutingDraft(draft([mk('S-01','PIECE','PIECE'),mk('S-02','PIECE','METER'),mk('S-03','PIECE','PIECE','0.5')]));
  assert.equal(v.steps[0].sequence,1);
  assert.equal(v.steps[2].sequence,3);
  assert.equal(v.steps[2].incomingMultiplier,'0.5');
  assert.equal(v.steps[1].outputUnit,'METER');
});
test('different units require explicit approved ratio', () => {
  assert.throws(()=>policy.parseRoutingDraft(draft([mk('S-01','PIECE','METER'),mk('S-02','PIECE','PIECE')])),/نسبت/);
});
test('same units must transfer the exact verified quantity', () => {
  assert.equal(policy.exactTransfer('87','PIECE','PIECE',null),'87');
  assert.equal(policy.exactTransfer('10.5','METER','METER',null),'10.5');
  assert.throws(()=>policy.exactTransfer('87','PIECE','PIECE','1'));
  assert.throws(()=>policy.parseRoutingDraft(draft([mk('S-01','PIECE','PIECE'),mk('S-02','PIECE','PIECE','1')])),/خالی/);
});
test('dimensional transfer is exact fixed point, not floating point', () => {
  assert.equal(policy.exactTransfer('12','METER','PIECE','0.5'),'6');
  assert.equal(policy.exactTransfer('0.125','KILOGRAM','GRAM','1000'),'125');
  assert.equal(policy.exactTransfer('2','PIECE','METER','0.3333'),'0.6666');
});
test('fractional countable output and unrepresentable precision fail closed', () => {
  assert.throws(()=>policy.exactTransfer('3','METER','PIECE','0.5'),/شمارشی/);
  assert.throws(()=>policy.exactTransfer('0.0001','METER','KILOGRAM','0.0001'),/چهار رقم/);
  assert.throws(()=>policy.exactTransfer('10','METER','PIECE',null),/تعریف نشده/);
});
test('untrusted fields and malformed inputs are blocked', () => {
  assert.throws(()=>policy.parseRoutingDraft({...draft([mk('S-01','PIECE','PIECE')]),admin:true}),/ناشناس/);
  assert.throws(()=>policy.parseRoutingDraft(draft([{...mk('S-01','PIECE','PIECE'),sequence:199}])),/ناشناس/);
  assert.throws(()=>policy.parseRoutingDraft(draft([mk('S-01','PIECE','PIECE'),mk('s-01','PIECE','PIECE')])),/تکراری/);
  assert.throws(()=>policy.parseRoutingDraft(draft([mk('S-01','PIECE','PIECE','0.5')])),/اولین/);
  assert.throws(()=>policy.parseRoutingDraft(draft([mk('S-01','PIECE','PIECE'),{...mk('S-02','PIECE','PIECE'),requiresQC:'yes'}])),/مشخص/);
  assert.throws(()=>policy.parseRoutingDraft(draft([])),/۱ تا ۳۰/);
  assert.throws(()=>policy.parseRoutingDraft(draft(Array.from({length:31},(_,i)=>mk('S-'+String(i+1).padStart(2,'0'),'PIECE','PIECE')))),/۱ تا ۳۰/);
});
test('route units are enforced by the server, not the browser', () => {
  assert.doesNotThrow(()=>policy.assertRoutingUnits({inputUnit:'PIECE',outputUnit:'METER'},{inputUnit:'PIECE',outputUnit:'METER'}));
  assert.throws(()=>policy.assertRoutingUnits({inputUnit:'PIECE',outputUnit:'METER'},{inputUnit:'METER',outputUnit:'METER'}));
  assert.throws(()=>policy.assertRoutingUnits({inputUnit:'PIECE',outputUnit:'METER'},{inputUnit:'PIECE',outputUnit:'PIECE'}));
});
test('legacy steps without configured units remain accepted', () => {
  assert.doesNotThrow(()=>policy.assertRoutingUnits({inputUnit:null,outputUnit:null},{inputUnit:'METER',outputUnit:'PIECE'}));
});
