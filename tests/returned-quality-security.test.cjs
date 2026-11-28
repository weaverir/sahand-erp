const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
test('returned QC GET/POST require separate server-side global permissions and same origin for writes', () => {
  const get=read('app/api/warehouse/quality/returns/route.ts');
  const post=read('app/api/warehouse/quality/returns/[batchId]/decision/route.ts');
  assert.match(get,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.view"\)/);
  assert.match(post,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.approve"\)/);
  assert.match(post,/assertSameOriginRequest\(request\)/);
  assert.match(post,/parseQualityDecision/);
  assert.match(post,/Buffer\.byteLength/);
  assert.doesNotMatch(get,/export async function POST/);
  assert.doesNotMatch(get+post,/export const runtime/);
});
test('reclassification is atomic, one-time and never issues inventory movement', () => {
  const source=read('modules/warehouse/returned-quality-service.ts');
  assert.match(source,/isolationLevel: "Serializable"/);
  assert.match(source,/assertReturnedQualitySnapshot/);
  assert.match(source,/line\.returnRecord\.requestedByUserId === actorUserId \|\| line\.returnRecord\.receivedByUserId === actorUserId/);
  assert.match(source,/stockBalance\.updateMany/);
  assert.match(source,/batch\.updateMany/);
  assert.match(source,/qualityStatus: "PENDING"/);
  assert.match(source,/WAREHOUSE_RETURN_QUALITY_DECIDED/);
  assert.match(source,/measurementVerified: false/);
  assert.doesNotMatch(source,/stockMovement\.(create|update|delete)|stockBalance\.(create|upsert)|\$executeRaw|\$queryRaw/);
  assert.doesNotMatch(source,/productionMaterialReturn\.(update|create|delete)|stockMeasurement\.(create|update|delete)/);
});
test('quality uses existing warehouse page as two tabs and does not change production handoff', () => {
  const page=read('app/(erp)/warehouse/quality/page.tsx');
  const tabs=read('app/(erp)/warehouse/quality/quality-tabs-client.tsx');
  assert.match(page,/requirePagePermission\("warehouse\.goods_receipt\.view"\)/);
  assert.match(page,/DataScope\.ALL/);
  assert.match(page,/QualityTabsClient/);
  assert.match(tabs,/QualityInspectionClient/);
  assert.match(tabs,/ReturnedQualityClient/);
  assert.match(tabs,/مواد برگشتی از تولید/);
});
