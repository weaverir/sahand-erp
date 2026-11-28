const { test }=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('report and supervisor decision require same-origin and distinct authorization',()=>{
  const r=read('app/api/production/consumption/reports/route.ts');
  const d=read('app/api/production/consumption/reports/[id]/decision/route.ts');
  assert.match(r,/assertSameOriginRequest\(request\)/);
  assert.match(r,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
  assert.match(r,/authorizeRequest\(request, "production\.work_order\.view"\)/);
  assert.match(d,/assertSameOriginRequest\(request\)/);
  assert.match(d,/authorizeGlobalRequest\(request, "production\.work_order\.approve"\)/);
  assert.doesNotMatch(r+d,/export const runtime/);
});
test('station material reports are append-only revisions with reviewer and immutable lines',()=>{
  const schema=read('prisma/schema.prisma');
  const sql=read('prisma/migrations/20261124183000_production_material_reports/migration.sql');
  assert.match(schema,/model ProductionMaterialReport \{/);
  assert.match(schema,/@@unique\(\[handoffId, revision\]\)/);
  assert.match(schema,/model ProductionMaterialReportLine \{/);
  assert.match(sql,/CREATE UNIQUE INDEX "ProductionMaterialReport_active_handoff_key"/);
  assert.match(sql,/"status" IN \('SUBMITTED','VERIFIED'\)/);
  assert.doesNotMatch(sql,/ALTER TABLE "(?:StockBalance|StockReservation|StockMovement|MaterialIssueKit)"/);
  assert.doesNotMatch(sql,/(?:DELETE FROM|DROP TABLE)/i);
});
test('service never mutates warehouse stock or overrides station output approval',()=>{
  const service=read('modules/production/station-material-service.ts');
  for(const mutation of ['stockBalance.update','stockMovement.create','stockReservation.delete','materialIssueKit.update','productionStationHandoff.update']){
    assert.equal(service.includes(mutation),false,mutation);
  }
  assert.match(service,/isolationLevel: "Serializable"/);
  assert.match(service,/reportedByUserId === actorId/);
  assert.match(service,/status: "VERIFIED", handoff: \{ kitId: report\.handoff\.kitId/);
  assert.match(service,/canApproveMaterialReport/);
});
test('consumption page is permission-guarded and linked in production shell and landing',()=>{
  const page=read('app/(erp)/production/consumption/page.tsx');
  assert.match(page,/requirePagePermission\("production\.work_order\.view"\)/);
  assert.match(page,/DataScope.ALL/);
  assert.match(read('components/layout/erp-shell.tsx'),/href: "\/production\/consumption"/);
  assert.match(read('app/(erp)/production/page.tsx'),/href: "\/production\/consumption"/);
});

test('next station requires the most recent material report for each previous step to be signed',()=>{
  const service=read('modules/production/execution-service.ts');
  assert.match(service,/tx\.productionMaterialReport\.findMany\(\{/);
  assert.match(service,/orderBy: \{ revision: "desc" \}/);
  assert.match(service,/latest\.has\(report\.handoffId\)/);
  assert.match(service,/status === "VERIFIED"/);
  assert.match(service,/if \(previous\.some\(p => !signedIds\.has\(p\.id\)\)\)/);
});
