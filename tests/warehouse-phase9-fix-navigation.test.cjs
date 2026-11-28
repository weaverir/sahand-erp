const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('availability mapper sends item identity expected by policy',()=>{
  const source = read('modules/warehouse/warehouse-read-service.ts');
  assert.match(source,/projectStockAvailability\(\{[\s\S]*?itemId: item\.id/);
});
test('warehouse shell links all real pages and leaves management reserved',()=>{
  const shell=read('components/layout/erp-shell.tsx');
  for(const route of ['/warehouse','/warehouse/stock','/warehouse/reservations','/warehouse/movements']){
    assert.ok(shell.includes(`href: "${route}"`),route);
  }
  assert.match(shell,/بخش مدیریت فعلاً بدون زیرمنو است/);
  assert.doesNotMatch(shell,/managementNavigation/);
});
test('movement page and API both enforce global stock permission',()=>{
  const page=read('app/(erp)/warehouse/movements/page.tsx');
  const api=read('app/api/warehouse/movements/route.ts');
  assert.match(page,/requirePagePermission\("warehouse\.stock\.view"\)/);
  assert.match(page,/DataScope\.ALL/);
  assert.match(api,/authorizeGlobalRequest\(request, "warehouse\.stock\.view"\)/);
  assert.match(api,/export async function GET/);
  assert.doesNotMatch(api,/export (?:async )?function (POST|PUT|PATCH|DELETE)|export const runtime/);
});
test('movement service is strictly read-only and snapshot-consistent',()=>{
  const service=read('modules/warehouse/warehouse-movement-service.ts');
  assert.doesNotMatch(service,/\.(create|update|delete|upsert|createMany|updateMany|deleteMany|executeRaw|queryRaw)\s*\(/);
  assert.match(service,/RepeatableRead/);
  assert.match(service,/stockMovement\.findMany/);
  assert.match(service,/stockMovement\.count/);
});
test('warehouse landing page advertises movement history',()=>{
  assert.match(read('app/(erp)/warehouse/page.tsx'),/href: "\/warehouse\/movements"/);
});
