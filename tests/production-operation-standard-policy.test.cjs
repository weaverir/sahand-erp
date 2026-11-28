const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const source = pathToFileURL(path.resolve(__dirname, '../modules/production/operation-standard-policy.ts')).href;
const load = import(source);
const parseDraft = (obj={}) => ({ machineId: 'machine_12345', routingStepId: 'routing_12345', outputUnit: 'PIECE', goodPerHour: '100', notes: 'زمان‌سنجی مستقل', ...obj });
const row = (overrides={}) => ({ acceptedAt:'2026-11-24T08:00:00Z', submittedAt:'2026-11-24T09:00:00Z',
 sessionStartsAt:'2026-11-24T07:00:00Z', sessionEndsAt:'2026-11-24T15:00:00Z', status:'VERIFIED',
 outputUnit:'PIECE', goodQuantity:'80', scrapQuantity:'3', downtimes:[],
 standard:{goodPerHour:'100',outputUnit:'PIECE',activatedAt:'2026-11-23T10:00:00Z'},...overrides});
test('draft accepts only typed bounded machine/operation rate and notes', async ()=>{
  const {parseStandardDraft} = await load;
  assert.deepEqual(parseStandardDraft(parseDraft()), {machineId:'machine_12345',routingStepId:'routing_12345',outputUnit:'PIECE',goodPerHour:'100',notes:'زمان‌سنجی مستقل'});
  assert.equal(parseStandardDraft(parseDraft({goodPerHour:'12.5000'})).goodPerHour,'12.5');
});
test('draft rejects extra fields, injection, zero, negative, exponent and overprecision', async ()=>{
  const {parseStandardDraft} = await load;
  for(const invalid of [{foo:'bar'},{goodPerHour:'0'},{goodPerHour:'-1'},{goodPerHour:'1e4'},
    {goodPerHour:'10.12345'},{goodPerHour:25},{outputUnit:'CURRENCY'},{routingStepId:'1'}]) {
      assert.throws(()=>parseStandardDraft(parseDraft(invalid)));
    }
});
test('as-of standard selects historically active version even after retirement', async ()=>{
  const {asOfStandard} = await load;
  const standards = [{id:'new',machineId:'m',routingStepId:'s',status:'ACTIVE',outputUnit:'PIECE',activatedAt:'2026-11-24T10:00:00Z'},
  {id:'old',machineId:'m',routingStepId:'s',status:'RETIRED',outputUnit:'PIECE',activatedAt:'2026-11-20T10:00:00Z'},
  {id:'draft',machineId:'m',routingStepId:'s',status:'DRAFT',outputUnit:'PIECE',activatedAt:null}];
  assert.equal(asOfStandard(standards,'m','s','PIECE','2026-11-24T08:00:00Z')?.id,'old');
  assert.equal(asOfStandard(standards,'m','s','PIECE','2026-11-24T11:00:00Z')?.id,'new');
  assert.equal(asOfStandard(standards,'m','s','PIECE','2026-11-19T11:00:00Z'),null);
});
test('unit replacement cannot fall back to obsolete matching-unit version', async()=>{
  const {asOfStandard} = await load;
  assert.equal(asOfStandard([
    {machineId:'m',routingStepId:'s',status:'RETIRED',outputUnit:'PIECE',activatedAt:'2026-11-20T00:00:00Z'},
    {machineId:'m',routingStepId:'s',status:'ACTIVE',outputUnit:'METER',activatedAt:'2026-11-22T00:00:00Z'},
  ],'m','s','PIECE','2026-11-23T00:00:00Z'),null);
});
test('observed good 80 vs standard 100 per hour => 80% descriptive attainment', async()=>{
  const {evaluateStationStandard} = await load;
  const res=evaluateStationStandard(row());
  assert.equal(res.actualGoodPerHour,80);
  assert.equal(res.expectedGood,'100');
  assert.equal(res.attainmentPercentage,80);
  assert.equal(res.eligibleMinutes,60);
});
test('approved machine failure excludes overlapping eligible interval exactly once', async()=>{
  const {evaluateStationStandard} = await load;
  const r=evaluateStationStandard(row({downtimes:[
    {status:'CONFIRMED',reason:'MACHINE_FAILURE',startsAt:'2026-11-24T08:10:00Z',endsAt:'2026-11-24T08:25:00Z'},
    {status:'CONFIRMED',reason:'POWER_OUTAGE',startsAt:'2026-11-24T08:20:00Z',endsAt:'2026-11-24T08:40:00Z'},
    {status:'REPORTED',reason:'MACHINE_FAILURE',startsAt:'2026-11-24T08:40:00Z',endsAt:'2026-11-24T08:50:00Z'},
  ]}));
  assert.equal(r.excludedMinutes,30);
  assert.equal(r.eligibleMinutes,30);
  assert.equal(r.expectedGood,'50');
  assert.equal(r.actualGoodPerHour,160);
  assert.equal(r.attainmentPercentage,160);
});
test('operator-related and unapproved machine downtime never excluded', async()=>{
  const {evaluateStationStandard} = await load;
  const r=evaluateStationStandard(row({downtimes:[
    {status:'CONFIRMED',reason:'OPERATOR_RELATED',startsAt:'2026-11-24T08:00:00Z',endsAt:'2026-11-24T08:30:00Z'},
    {status:'REPORTED',reason:'MACHINE_FAILURE',startsAt:'2026-11-24T08:30:00Z',endsAt:'2026-11-24T09:00:00Z'},
  ]}));
  assert.equal(r.eligibleMinutes,60);
  assert.equal(r.excludedMinutes,0);
});
test('legacy verified station before standard has no backwards benchmark', async()=>{
  const {evaluateStationStandard} = await load;
  assert.match(evaluateStationStandard(row({standard:null})).reason,/استاندارد/);
  assert.equal(evaluateStationStandard(row({standard:{goodPerHour:'100',outputUnit:'PIECE',activatedAt:'2026-11-25T00:00:00Z'}})).attainmentPercentage,null);
});
test('incomplete, nonverified, outside shift, unit mismatch, zero elapsed have no score', async()=>{
  const {evaluateStationStandard} = await load;
  for (const invalid of [{status:'ACCEPTED'},{goodQuantity:null},{submittedAt:null},
    {submittedAt:'2026-11-24T08:00:00Z'},{acceptedAt:'2026-11-24T06:59:00Z'},
    {standard:{goodPerHour:'100',outputUnit:'METER',activatedAt:'2026-11-23T00:00:00Z'}}]) {
    assert.equal(evaluateStationStandard(row(invalid)).attainmentPercentage,null);
  }
});
test('fractional dimensional good remains separate with fixed point precision', async()=>{
  const {evaluateStationStandard} = await load;
  const r=evaluateStationStandard(row({outputUnit:'METER',goodQuantity:'7.5',scrapQuantity:'0.25',standard:{goodPerHour:'10',outputUnit:'METER',activatedAt:'2026-11-23T00:00:00Z'}}));
  assert.equal(r.expectedGood,'10');
  assert.equal(r.actualGoodPerHour,7.5);
  assert.equal(r.attainmentPercentage,75);
});
test('source objects are not mutated by evaluation', async()=>{
  const {evaluateStationStandard}=await load;
  const arg=row({downtimes:[]});
  const original=JSON.stringify(arg);
  evaluateStationStandard(arg);
  assert.equal(JSON.stringify(arg),original);
});
