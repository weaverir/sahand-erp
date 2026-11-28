const test=require('node:test');const assert=require('node:assert/strict');
const {parseMeasurementDraft,parseMeasurementDecision,buildMeasurementPosition,verifiedMeasurementRemaining}=require('../modules/warehouse/stock-measurement-policy.ts');
const valid={stockBalanceId:'stock_b_001',measuredQuantity:'98.1250',method:'LENGTH_COUNTER',instrumentCode:'MTR-09',evidenceReference:'DOC-2026-ROLL-9'};
test('requires instrument, documentary evidence and strict decimal precision',()=>{
 const parsed=parseMeasurementDraft(valid);assert.equal(parsed.measuredQuantity,'98.125');assert.equal(parsed.notes,null);
 for(const change of [{measuredQuantity:'1e9'},{measuredQuantity:'1.00001'},{measuredQuantity:'-5'},{measuredQuantity:'0'},{instrumentCode:''},{evidenceReference:'abc'},{unknown:true}])assert.throws(()=>parseMeasurementDraft({...valid,...change}));
});
test('review requires explicit decision and meaningful note',()=>{
 assert.equal(parseMeasurementDecision({decision:'APPROVED',note:'اندازه‌گیری کنترل شد'}).decision,'APPROVED');
 for(const raw of [{decision:'INVALID',note:'xxxx xxxx'},{decision:'APPROVED',note:''},{decision:'APPROVED',note:'recheck ok',actorUserId:'other'}])assert.throws(()=>parseMeasurementDecision(raw));
});
test('physical lower than book: only physical verified, difference stays uncertain',()=>{
 assert.deepEqual(buildMeasurementPosition('95.35','100'),{verifiedRemaining:'95.35',unverifiedBookQuantity:'4.65',excessUnposted:'0'});
});
test('physical higher than book: no inventing stock',()=>{
 assert.deepEqual(buildMeasurementPosition('110','100'),{verifiedRemaining:'100',unverifiedBookQuantity:'0',excessUnposted:'10'});
});
test('verified position reconciles with ledger through successive kit issues',()=>{
 const cert={status:'APPROVED',verifiedRemaining:'95.35',unverifiedBookQuantity:'4.65'};
 assert.equal(verifiedMeasurementRemaining('100',cert),'95.35');
 assert.equal(verifiedMeasurementRemaining('60',{...cert,verifiedRemaining:'55.35'}),'55.35');
});
test('certificate with mismatched or missing evidence never authorizes stock',()=>{
 assert.equal(verifiedMeasurementRemaining('101',{status:'APPROVED',verifiedRemaining:'95',unverifiedBookQuantity:'5'}),null);
 assert.equal(verifiedMeasurementRemaining('100',{status:'PENDING',verifiedRemaining:'95',unverifiedBookQuantity:'5'}),null);
 assert.equal(verifiedMeasurementRemaining('100',null),null);
});
test('measured unit allocation accepts fractional quantities only with approved certificate',()=>{
 const {allocateMaterialBatches}=require('../modules/warehouse/material-kit-policy.ts');
 assert.deepEqual(allocateMaterialBatches('12.375','METER',[{batchId:'roll-1',available:'12.5',reserved:'0.125',batchApproved:true,active:true,measurementVerified:true}]),[{batchId:'roll-1',quantity:'12.375'}]);
 assert.throws(()=>allocateMaterialBatches('12.375','METER',[{batchId:'roll-1',available:'100',reserved:'0',batchApproved:true,active:true}]),/اندازه‌گیری/);
});

test('measurement method must match meter, weight or volume unit',()=>{
 const {assertMeasurementMethodForUnit}=require('../modules/warehouse/stock-measurement-policy.ts');
 assert.doesNotThrow(()=>assertMeasurementMethodForUnit('METER','LENGTH_COUNTER'));
 assert.doesNotThrow(()=>assertMeasurementMethodForUnit('KILOGRAM','SCALE'));
 assert.doesNotThrow(()=>assertMeasurementMethodForUnit('LITER','FLOW_METER'));
 assert.throws(()=>assertMeasurementMethodForUnit('METER','SCALE'));
 assert.throws(()=>assertMeasurementMethodForUnit('KILOGRAM','LENGTH_COUNTER'));
});
