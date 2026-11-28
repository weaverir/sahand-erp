const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const target = path.resolve(__dirname, '../modules/production/scrap-analytics-policy.ts');
let api;
async function policy() { if (!api) api = await import('file://' + target.replace(/\\/g, '/')); return api; }
test('proposal permits enumerated causes and rejects injected fields', async () => {
  const p = await policy();
  const ok = { handoffId: 'handoff_test_abc', sourceType: 'MATERIAL', sourceId: 'report_line_abc', cause: 'RAW_MATERIAL_DEFECT', note: 'مواد اولیه در حین عملیات شکست.' };
  assert.deepEqual(p.parseScrapProposal(ok), ok);
  assert.throws(() => p.parseScrapProposal({...ok, punishment: true}), /فیلد/);
  assert.throws(() => p.parseScrapProposal({...ok, cause: 'OPERATOR_GUILTY'}), /علت/);
  assert.throws(() => p.parseScrapProposal({...ok, note: ' '}), /متن/);
});
test('source must be verified with positive quantity and matching output id', async () => {
  const p = await policy();
  const x = {handoffStatus:'VERIFIED',sourceStatus:'VERIFIED',sourceQuantity:'3',sourceUnit:'PIECE',sourceType:'OUTPUT',sourceId:'handoff_test_abc',handoffId:'handoff_test_abc',operatorId:'operator_abc',supervisorId:'supervisor_abc',actorId:'operator_abc'};
  assert.deepEqual(p.assertScrapSource(x),{quantity:'3',unit:'PIECE'});
  assert.throws(() => p.assertScrapSource({...x,sourceId:'another_handoff_abc'}),/شناسه خروجی/);
  assert.throws(() => p.assertScrapSource({...x,sourceStatus:'SUBMITTED'}),/تأیید/);
  assert.throws(() => p.assertScrapSource({...x,sourceQuantity:'0'}),/مثبت/);
  assert.throws(() => p.assertScrapSource({...x,sourceQuantity:'0.1'}),/اعشاری/);
  assert.throws(() => p.assertScrapSource({...x,actorId:'unrelated_user_abc'}),/اپراتور/);
});
test('reasons remain allegations until an independent reviewer confirms them', async () => {
  const p = await policy();
  assert.deepEqual(p.parseScrapReview({decision:'CONFIRMED', note:'تأیید پس از ارزیابی فنی'}),{decision:'CONFIRMED',note:'تأیید پس از ارزیابی فنی'});
  assert.throws(() => p.parseScrapReview({decision:'APPROVED',note:'ok'}),/تصمیم/);
  const x={ currentStatus:'REPORTED', reporterId:'reporter_abc', operatorId:'operator_abc', reviewerId:'independent_abc' };
  assert.doesNotThrow(() => p.assertScrapReview(x));
  assert.throws(() => p.assertScrapReview({...x,reviewerId:'reporter_abc'}),/مستقل/);
  assert.throws(() => p.assertScrapReview({...x,reviewerId:'operator_abc'}),/مستقل/);
  assert.throws(() => p.assertScrapReview({...x,currentStatus:'CONFIRMED'}),/قبلاً/);
});
test('technical stoppage is excluded only when manager confirmed', async () => {
  const p = await policy();
  const start='2026-11-24T08:00:00Z',end='2026-11-24T16:00:00Z';
  const d = (from,to,status,reason) => ({startsAt:`2026-11-24T${from}:00Z`,endsAt:`2026-11-24T${to}:00Z`,status,reason});
  const r=p.descriptiveShiftRate({startsAt:start,endsAt:end,downtimes:[d('10:00','11:00','CONFIRMED','MACHINE_FAILURE'),d('10:30','11:30','CONFIRMED','POWER_OUTAGE'),d('13:00','14:00','REPORTED','MACHINE_FAILURE'),d('14:00','15:00','CONFIRMED','OPERATOR_RELATED')],outputs:[{routingStepId:'operation_one',unit:'PIECE',good:'70',scrap:'5'}]});
  assert.equal(r.excludedMachineMinutes,90);
  assert.equal(r.eligibleMinutes,390);
  assert.equal(r.goodPerEligibleHour,10.77);
  assert.equal(r.yieldPercentage,93.33);
  assert.equal(r.rejected,'5');
});
test('different operations and units are never compared or totaled', async () => {
  const p = await policy();
  const base={startsAt:'2026-11-24T08:00:00Z',endsAt:'2026-11-24T16:00:00Z',downtimes:[]};
  const x=p.descriptiveShiftRate({...base,outputs:[{routingStepId:'stepA',unit:'PIECE',good:'10',scrap:'2'},{routingStepId:'stepB',unit:'PIECE',good:'20',scrap:'1'}]});
  assert.equal(x.goodPerEligibleHour,null);
  assert.match(x.reason,/عملیات/);
  assert.equal(p.descriptiveShiftRate({...base,outputs:[]}).goodPerEligibleHour,null);
});

test('confirmed causes only are summarized without mixing material and output or units', async () => {
  const p=await policy();
  const row={sourceType:'MATERIAL',cause:'MACHINE_FAILURE',unit:'PIECE',status:'CONFIRMED',quantity:'2'};
  const result=p.confirmedScrapBreakdown([row,{...row,quantity:'3'},{...row,status:'REPORTED',quantity:'100'},
    {...row,sourceType:'OUTPUT',quantity:'4'},{...row,unit:'METER',quantity:'1.5'}]);
  assert.equal(result.length,3);
  assert.deepEqual(result.find(x=>x.sourceType==='MATERIAL' && x.unit==='PIECE'),{sourceType:'MATERIAL',cause:'MACHINE_FAILURE',unit:'PIECE',quantity:'5',cases:2});
});
