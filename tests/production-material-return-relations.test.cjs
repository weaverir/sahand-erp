const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const schema = fs.readFileSync(path.join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf8');
function model(name) {
  const start = schema.indexOf(`model ${name} {`);
  assert.notEqual(start, -1, `missing model ${name}`);
  const end = schema.indexOf('\n}', start);
  assert.notEqual(end, -1, `unterminated model ${name}`);
  return schema.slice(start, end + 2);
}

test('material return source and received batches are related to Batch, never Item', () => {
  const item = model('Item');
  const batch = model('Batch');
  const returnLine = model('ProductionMaterialReturnLine');
  assert.doesNotMatch(item, /returnSourceLines|returnReceivedLine/);
  assert.match(batch, /returnSourceLines\s+ProductionMaterialReturnLine\[\]\s+@relation\("MaterialReturnSourceBatch"\)/);
  assert.match(batch, /returnReceivedLine\s+ProductionMaterialReturnLine\?\s+@relation\("MaterialReturnReceivedBatch"\)/);
  assert.match(returnLine, /sourceBatch\s+Batch\s+@relation\("MaterialReturnSourceBatch",/);
  assert.match(returnLine, /receivedBatch\s+Batch\?\s+@relation\("MaterialReturnReceivedBatch",/);
  assert.match(returnLine, /receivedBatchId\s+String\?\s+@unique/);
});

test('return request belongs to material issue kit, not routing step', () => {
  const kit = model('MaterialIssueKit');
  const routingStep = model('RoutingStep');
  const returnHeader = model('ProductionMaterialReturn');
  assert.match(kit, /materialReturns\s+ProductionMaterialReturn\[\]/);
  assert.doesNotMatch(routingStep, /materialReturns/);
  assert.match(returnHeader, /kit\s+MaterialIssueKit\s+@relation\(fields:\s*\[kitId\]/);
});

test('return destination and line relations retain their opposite sides', () => {
  const location = model('StockLocation');
  const kitLine = model('MaterialIssueKitLine');
  assert.match(location, /materialReturns\s+ProductionMaterialReturn\[\]/);
  assert.match(kitLine, /materialReturnLines\s+ProductionMaterialReturnLine\[\]/);
});
