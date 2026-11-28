const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const policy = import(pathToFileURL(path.resolve(__dirname, '../modules/warehouse/returned-quality-policy.ts')).href);
const base = () => ({
  batchId: 'new-batch', batchItemId: 'item-1', batchStatus: 'PENDING',
  lineCount: 1, goodsReceiptLineCount: 0, activeReservationCount: 0, measurementCount: 0,
  itemId: 'item-1', itemActive: true, returnId: 'return-123', returnStatus: 'RECEIVED', returnReceived: true,
  destinationLocationId: 'loc-1', kitId: 'kit-7', kitLineId: 'kit-line-9',
  sourceBatchId: 'original-batch', kitLineBatchId: 'original-batch', expectedQuantity: '4.1250',
  movements: [{
    itemId:'item-1',batchId:'new-batch',referenceId:'return-123',referenceType:'PRODUCTION_MATERIAL_RETURN',
    movementType:'RETURN',status:'POSTED',posted:true,quantity:'4.125',
    sourceLocationId:null,destinationLocationId:'loc-1',
    description:'Production kit kit-7; kit line kit-line-9; original batch original-batch',
  }],
  balances:[{itemId:'item-1',batchId:'new-batch',locationId:'loc-1',status:'QUARANTINE',quantity:'4.125'}],
});
test('accepts one exact posted return in quarantine with original batch traceability', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  assert.doesNotThrow(() => assertReturnedQualitySnapshot(base()));
});
test('permits exact counted returns without decimal drift', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  const x=base(); x.expectedQuantity='102.0000'; x.movements[0].quantity='102'; x.balances[0].quantity='102';
  assert.doesNotThrow(() => assertReturnedQualitySnapshot(x));
});
test('blocks supplier receipt masquerading as a production return', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  const x=base();x.movements[0].referenceType='GOODS_RECEIPT';
  assert.throws(() => assertReturnedQualitySnapshot(x), /مغایرت/);
  const y=base();y.goodsReceiptLineCount=1;
  assert.throws(() => assertReturnedQualitySnapshot(y), /اصالت/);
});
test('rejects duplicate ledger rows and unexpected reservation or measurement', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  const x=base(); x.movements.push({...x.movements[0]});
  assert.throws(() => assertReturnedQualitySnapshot(x), /یکتا/);
  const y=base();y.balances.push({...y.balances[0]});
  assert.throws(() => assertReturnedQualitySnapshot(y), /یکتا/);
  const z=base();z.activeReservationCount=1;
  assert.throws(() => assertReturnedQualitySnapshot(z), /اصالت/);
  const m=base();m.measurementCount=1;
  assert.throws(() => assertReturnedQualitySnapshot(m), /اصالت/);
});
test('fails closed on invalid return state and already-decided quality', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  for(const change of [{returnStatus:'REQUESTED'},{returnReceived:false},{batchStatus:'APPROVED'},{batchStatus:'REJECTED'},{itemActive:false}]) {
    assert.throws(() => assertReturnedQualitySnapshot({...base(),...change}), /اصالت/);
  }
});
test('refuses mismatched material identity, original batch and location', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  for(const change of [{batchItemId:'item-2'},{kitLineBatchId:'other-batch'}]) {
    assert.throws(() => assertReturnedQualitySnapshot({...base(),...change}), /اصالت/);
  }
  const x=base();x.balances[0].locationId='wrong-location';
  assert.throws(() => assertReturnedQualitySnapshot(x), /مغایرت/);
  const y=base();y.movements[0].description='unexpected';
  assert.throws(() => assertReturnedQualitySnapshot(y), /مغایرت/);
});
test('rejects shortage, fabricated surplus, blocked stock and wrong posting type', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  const x=base();x.balances[0].quantity='4.1249';
  assert.throws(() => assertReturnedQualitySnapshot(x), /مغایرت/);
  const y=base();y.movements[0].quantity='4.1251';
  assert.throws(() => assertReturnedQualitySnapshot(y), /مغایرت/);
  const z=base();z.balances[0].status='AVAILABLE';
  assert.throws(() => assertReturnedQualitySnapshot(z), /مغایرت/);
  const w=base();w.movements[0].status='DRAFT';
  assert.throws(() => assertReturnedQualitySnapshot(w), /مغایرت/);
});
test('does not modify caller state on success', async () => {
  const { assertReturnedQualitySnapshot } = await policy;
  const source=base();const before=JSON.stringify(source);
  assertReturnedQualitySnapshot(source);
  assert.equal(JSON.stringify(source),before);
});
