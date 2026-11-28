const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
test('QC viewing and decisions use server-side global RBAC and same-origin',()=>{
  const page=read('app/(erp)/warehouse/quality/page.tsx');
  const get=read('app/api/warehouse/quality/route.ts');
  const post=read('app/api/warehouse/quality/[batchId]/decision/route.ts');
  assert.match(page,/requirePagePermission\("warehouse\.goods_receipt\.view"\)/);
  assert.match(page,/DataScope\.ALL/);
  assert.match(get,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.view"\)/);
  assert.match(post,/assertSameOriginRequest\(request\)/);
  assert.match(post,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.approve"\)/);
  assert.doesNotMatch(get+post,/export const runtime|\$queryRaw|\$executeRaw/);
  assert.doesNotMatch(get,/function POST/);
});
test('QC must run in serializable transaction and atomically reclassify existing balance',()=>{
  const code=read('modules/warehouse/quality-inspection-service.ts');
  assert.match(code,/isolationLevel: "Serializable"/);
  assert.match(code,/assertQualityBatchSnapshot/);
  assert.match(code,/warehouse|stockBalance\.updateMany/);
  assert.match(code,/qualityStatus: "PENDING"/);
  assert.match(code,/WAREHOUSE_QUALITY_DECIDED/);
  assert.match(code,/measurementVerified: false/);
  assert.doesNotMatch(code,/stockMovement\.(create|update|delete)|\$executeRaw|\$queryRaw/);
  assert.doesNotMatch(code,/stockBalance\.upsert|stockBalance\.create|goodsReceipt\.update/);
});
test('QC routes appear in shell and warehouse landing, and management remains reserved',()=>{
  const shell=read('components/layout/erp-shell.tsx');
  const home=read('app/(erp)/warehouse/page.tsx');
  assert.match(shell,/href: "\/warehouse\/quality"/);
  assert.match(home,/href: "\/warehouse\/quality"/);
  assert.match(shell,/بخش مدیریت فعلاً بدون زیرمنو است/);
});
