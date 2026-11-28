const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const load = import(pathToFileURL(path.resolve(__dirname, '../modules/warehouse/quality-inspection-policy.ts')).href);

test('accepts explicit whole-batch approval with a meaningful inspection note', async () => {
  const { parseQualityDecision } = await load;
  assert.deepEqual(parseQualityDecision({decision:'APPROVED',note:'  کنترل نمونه اولیه سالم است  '}),
    {ok:true,value:{decision:'APPROVED',note:'کنترل نمونه اولیه سالم است'}});
});
test('rejects silent or mass assignment requests', async () => {
  const { parseQualityDecision } = await load;
  for (const input of [null, [], {}, {decision:'PENDING',note:'quality checked'},
    {decision:'REJECTED',note:''}, {decision:'REJECTED',note:'short'},
    {decision:'APPROVED',note:'quality checked',quantity:'999'},
    {decision:'APPROVED',note:1}, {decision:'APPROVED',note:'x'.repeat(501)}]) {
    assert.equal(parseQualityDecision(input).ok,false);
  }
});
function valid(){return {
  batchId:'batch123', itemId:'item123', receiptId:'receipt123', receiptLineId:'line123',
  expectedQuantity:'100', receiptStatus:'POSTED', batchStatus:'PENDING',
  receiptLineCount:1, activeReservationCount:0,
  movements:[{itemId:'item123',batchId:'batch123',referenceId:'receipt123',referenceType:'GOODS_RECEIPT',
    movementType:'RECEIPT',status:'POSTED',postedAt:true,quantity:'100.0000',
    sourceLocationId:null,destinationLocationId:'location123',description:'RECEIPT_LINE:line123'}],
  balances:[{itemId:'item123',batchId:'batch123',locationId:'location123',status:'QUARANTINE',quantity:'100'}],
};}
test('only the matching posted receipt and exact quarantined quantity can pass', async () => {
  const { assertQualityBatchSnapshot } = await load;
  assert.doesNotThrow(()=>assertQualityBatchSnapshot(valid()));
});
test('blocks unposted receipt, repeated decision, shared batch or active reservations', async () => {
  const { assertQualityBatchSnapshot } = await load;
  for(const patch of [{receiptStatus:'DRAFT'},{batchStatus:'APPROVED'},
    {batchStatus:'REJECTED'},{receiptLineCount:2},{activeReservationCount:1}]){
    assert.throws(()=>assertQualityBatchSnapshot({...valid(),...patch}));
  }
});
test('blocks wrong quantity, status, references, batch and destination', async () => {
  const { assertQualityBatchSnapshot } = await load;
  for(const patch of [{quantity:'99'},{quantity:'99.9999'},{status:'DRAFT'},
    {movementType:'ISSUE'},{referenceType:'PRODUCTION'},{referenceId:'other'},
    {itemId:'other'},{batchId:'other'},{destinationLocationId:'other'},
    {description:'RECEIPT_LINE:wrong'},{postedAt:false},{sourceLocationId:'location123'}]){
    const input=valid(); Object.assign(input.movements[0],patch);
    assert.throws(()=>assertQualityBatchSnapshot(input));
  }
  for(const patch of [{quantity:'101'},{status:'AVAILABLE'},{status:'BLOCKED'},
    {batchId:null},{locationId:'wrong'},{itemId:'wrong'}]){
    const input=valid();Object.assign(input.balances[0],patch);
    assert.throws(()=>assertQualityBatchSnapshot(input));
  }
});
test('blocks duplicate movements, extra balances and missing sources', async () => {
  const { assertQualityBatchSnapshot } = await load;
  for(const patch of [
    {movements:[]},{movements:[...valid().movements,...valid().movements]},
    {balances:[]},{balances:[...valid().balances,...valid().balances]},
    {expectedQuantity:'0'},{expectedQuantity:'-1'},{expectedQuantity:'3e5'},
  ]) assert.throws(()=>assertQualityBatchSnapshot({...valid(),...patch}));
});
