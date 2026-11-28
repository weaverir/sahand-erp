const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('analytics and cause routes use global RBAC, same origin and bounded body',()=>{
  const overview=read('app/api/production/quality/overview/route.ts');
  const post=read('app/api/production/quality/scrap-cases/route.ts');
  const decision=read('app/api/production/quality/scrap-cases/[id]/decision/route.ts');
  assert.match(overview,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
  assert.match(post,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
  assert.match(decision,/authorizeGlobalRequest\(request, "production\.work_order\.approve"\)/);
  for(const route of [post,decision]){assert.match(route,/assertSameOriginRequest\(request\)/);assert.match(route,/Buffer\.byteLength/);}
  for(const route of [overview,post,decision])assert.doesNotMatch(route,/export const runtime/);
  assert.match(overview,/Cache-Control/);
});
test('causes linked to verified source only; audit and two-person decision are serializable',()=>{
  const s=read('modules/production/scrap-analytics-service.ts');
  assert.match(s,/isolationLevel: "Serializable"/);
  assert.match(s,/loadVerifiedSource/);
  assert.match(s,/assertScrapSource/);
  assert.match(s,/assertScrapReview/);
  assert.match(s,/productionScrapCase\.updateMany/);
  assert.match(s,/status: "REPORTED"/);
  assert.match(s,/PRODUCTION_SCRAP_CAUSE_PROPOSED/);
  assert.match(s,/PRODUCTION_SCRAP_CAUSE_REVIEWED/);
  assert.doesNotMatch(s,/stockBalance\.(?:create|update|delete)|stockMovement\.(?:create|update|delete)|payroll\.(?:create|update|delete)|\$executeRaw/);
});
test('additive migration and schema have correctly paired handoff relation',()=>{
  const sql=read('prisma/migrations/20261124195000_production_scrap_causes/migration.sql');
  const schema=read('prisma/schema.prisma');
  assert.match(sql,/CREATE TABLE "ProductionScrapCase"/);
  assert.match(sql,/FOREIGN KEY \("handoffId"\) REFERENCES "ProductionStationHandoff"/);
  assert.doesNotMatch(sql,/DROP TABLE|ALTER TABLE "StockBalance"|ALTER TABLE "ProductionMaterialReport"/);
  assert.match(schema,/scrapCases ProductionScrapCase\[\]/);
  assert.match(schema,/model ProductionScrapCase \{/);
  assert.match(schema,/@@unique\(\[sourceType, sourceId, revision\]\)/);
});
test('only one new production navigation page with existing safeguards',()=>{
  const page=read('app/(erp)/production/quality/page.tsx');
  const shell=read('components/layout/erp-shell.tsx');
  const overview=read('app/(erp)/production/page.tsx');
  assert.match(page,/requirePagePermission\("production\.work_order\.view"\)/);
  assert.match(page,/DataScope\.ALL/);
  assert.match(shell,/"\/production\/quality"/);
  assert.match(overview,/"\/production\/quality"/);
  assert.match(shell,/const productionNavigation/);
});
