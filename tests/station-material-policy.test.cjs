const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const policyFile = path.resolve(__dirname, '../modules/production/station-material-policy.ts');
const policy = import(pathToFileURL(policyFile).href);
const kit = [
  { id: 'kit_line_001', itemId: 'item_0001', unit: 'PIECE', quantity: '105' },
  { id: 'kit_line_002', itemId: 'item_0002', unit: 'METER', quantity: '120.5000' },
];
const row = (id, consumed, scrap, remaining) => ({kitLineId:id,consumedQuantity:consumed,scrapQuantity:scrap,observedRemaining:remaining});
test('strictly parses complete report without arbitrary fields', async () => {
  const p = await policy;
  assert.deepEqual(p.readReportInput({handoffId:'handoff_12345',notes:'پایش مرحله',lines:[row('kit_line_001','100','5','0')]}).lines.length,1);
  assert.throws(()=>p.readReportInput({handoffId:'handoff_12345',notes:'',lines:[row('kit_line_001','100','0','5')],credit:10}),/فیلد/);
  assert.throws(()=>p.readReportInput({handoffId:'handoff_12345',lines:[row('kit_line_001','1','0','104'),row('kit_line_001','1','0','104')]}),/تکراری/);
});
test('debits all verified station usage without decimal drift', async () => {
  const p = await policy;
  const old = [row('kit_line_001','25','1','79'),row('kit_line_002','20.1234','0.8766','99.5000')];
  const next = [row('kit_line_001','75','4','0'),row('kit_line_002','90.5000','4','5')];
  const r = p.reconcileMaterialReport(kit,old,next);
  assert.equal(r.balanced,true);
  assert.equal(r.lines[0].availableBefore,'79');
  assert.equal(r.lines[0].expectedRemaining,'0');
  assert.equal(r.lines[1].availableBefore,'99.5');
  assert.equal(r.lines[1].expectedRemaining,'5');
  assert.equal(r.lines[1].balanced,true);
});
test('compares observed physical remainder without classifying shortage as theft', async () => {
  const p = await policy;
  const r = p.reconcileMaterialReport(kit,[],[row('kit_line_001','100','2','2'),row('kit_line_002','120.1000','0.1000','0.3000')]);
  assert.equal(r.balanced,false);
  assert.equal(r.lines[0].expectedRemaining,'3');
  assert.equal(r.lines[0].difference,'-1');
  assert.equal(r.lines[1].balanced,true);
});
test('rejects excess use, negative, exponent, and fractional piece amounts', async()=>{
  const p=await policy;
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('kit_line_001','106','0','0'),row('kit_line_002','0','0','120.5')]),/بیشتر/);
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('kit_line_001','1.5','0','103.5'),row('kit_line_002','0','0','120.5')]),/شمارشی/);
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('kit_line_001','-1','0','104'),row('kit_line_002','0','0','120.5')]),/معتبر/);
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('kit_line_001','1e2','0','5'),row('kit_line_002','0','0','120.5')]),/معتبر/);
});
test('rejects missing/foreign/duplicate kit lines and overconsumed legacy ledger', async()=>{
  const p=await policy;
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('kit_line_001','5','0','100')]),/تمام/);
  assert.throws(()=>p.reconcileMaterialReport(kit,[],[row('foreign_0001','5','0','100'),row('kit_line_002','0','0','120.5')]),/متعلق/);
  assert.throws(()=>p.reconcileMaterialReport(kit,[row('kit_line_001','110','0','0')],[row('kit_line_001','0','0','0'),row('kit_line_002','0','0','120.5')]),/بیشتر/);
});
test('supervisor cannot approve unbalanced, unverified or previous incomplete reports', async()=>{
  const p=await policy;
  const base={handoffStatus:'VERIFIED',reportStatus:'SUBMITTED',supervisorId:'manager_01',actorId:'manager_01',submittedById:'operator_01',hasUnverifiedPreviousHandoff:false,balanced:true};
  assert.doesNotThrow(()=>p.canApproveMaterialReport(base));
  assert.throws(()=>p.canApproveMaterialReport({...base,actorId:'operator_01'}),/مسئول/);
  assert.throws(()=>p.canApproveMaterialReport({...base,balanced:false}),/مغایرت/);
  assert.throws(()=>p.canApproveMaterialReport({...base,hasUnverifiedPreviousHandoff:true}),/قبلی/);
  assert.throws(()=>p.canApproveMaterialReport({...base,handoffStatus:'SUBMITTED'}),/خروجی/);
});
test('only homogeneous verified output permits descriptive throughput', async()=>{
  const p=await policy;
  assert.equal(p.throughputSnapshot({goodQuantities:[{quantity:'100',unit:'PIECE',routingStepId:'step_001'}],eligibleMinutes:390}).piecesPerEligibleHour,15.38);
  assert.equal(p.throughputSnapshot({goodQuantities:[{quantity:'100',unit:'PIECE',routingStepId:'step_001'},{quantity:'40',unit:'METER',routingStepId:'step_001'}],eligibleMinutes:390}).piecesPerEligibleHour,null);
  assert.equal(p.throughputSnapshot({goodQuantities:[],eligibleMinutes:0}).piecesPerEligibleHour,null);
});
test('zero usage can preserve all materials in custody',async()=>{
 const p=await policy;
 assert.equal(p.reconcileMaterialReport(kit,[],[row('kit_line_001','0','0','105'),row('kit_line_002','0','0','120.5')]).balanced,true);
});
