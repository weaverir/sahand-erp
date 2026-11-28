const test=require('node:test'); const assert=require('node:assert/strict');
const fs=require('node:fs'); const path=require('node:path');
const read=(p)=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
test('warehouse landing page links both operational read-only views',()=>{
  const s=read('app/(erp)/warehouse/page.tsx');
  assert.match(s,/href: "\/warehouse\/stock"/);
  assert.match(s,/href: "\/warehouse\/reservations"/);
  assert.match(s,/requirePagePermission\("warehouse\.stock\.view"\)/);
});
test('both warehouse pages require GLOBAL stock permission',()=>{
  for(const p of ['stock','reservations']){
    const s=read(`app/(erp)/warehouse/${p}/page.tsx`);
    assert.match(s,/DataScope\.ALL/);assert.match(s,/redirect\("\/forbidden"\)/);
  }
});
test('warehouse API routes expose GET only and enforce global permission',()=>{
  for(const p of ['availability','reservations']){
    const s=read(`app/api/warehouse/${p}/route.ts`);
    assert.match(s,/export async function GET/);
    assert.match(s,/authorizeGlobalRequest\(request, "warehouse\.stock\.view"\)/);
    assert.doesNotMatch(s,/export (?:async )?function (POST|PUT|PATCH|DELETE)|export const runtime/);
  }
});
test('warehouse DB service has no mutations or raw SQL',()=>{
  const s=read('modules/warehouse/warehouse-read-service.ts');
  assert.doesNotMatch(s,/\.(create|update|delete|upsert|createMany|updateMany|deleteMany|executeRaw|queryRaw)\s*\(/);
  assert.match(s,/RepeatableRead/);
  assert.match(s,/MAX_RELATED_ROWS/);
});
