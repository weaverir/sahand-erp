const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('warehouse receipt and production request use distinct global RBAC and same-origin checks',()=>{
  const request=read('app/api/production/material-returns/route.ts');
  const decision=read('app/api/warehouse/production-returns/[id]/decision/route.ts');
  const list=read('app/api/warehouse/production-returns/route.ts');
  assert.match(request,/assertSameOriginRequest\(request\)/);assert.match(request,/authorizeGlobalRequest\(request,"production\.work_order\.approve"\)/);
  assert.match(decision,/assertSameOriginRequest\(request\)/);assert.match(decision,/authorizeGlobalRequest\(request,"warehouse\.goods_receipt\.approve"\)/);
  assert.match(list,/authorizeGlobalRequest\(request,"warehouse\.stock\.view"\)/);
  assert.doesNotMatch(request+decision+list,/export const runtime/);
});
test('warehouse receiving posts in a serializable transaction to newly quarantined batches',()=>{
  const svc=read('modules/production/material-return-service.ts');
  assert.match(svc,/isolationLevel: "Serializable"/);
  assert.match(svc,/tx\.batch\.create\(/);assert.match(svc,/qualityStatus:"PENDING"/);
  assert.match(svc,/tx\.stockBalance\.create\(/);assert.match(svc,/status:"QUARANTINE"/);
  assert.match(svc,/movementType:"RETURN"/);assert.match(svc,/status:"POSTED"/);
  assert.match(svc,/row\.requestedByUserId===actorId/);assert.match(svc,/row\.qrCode!==input\.qrCode/);
  assert.match(svc,/tx\.productionMaterialReturn\.updateMany\(\{where:\{id,status:"REQUESTED"\}/);
  assert.match(svc,/returnSourceBatch|sourceBatchId/);
  assert.doesNotMatch(svc,/tx\.stockReservation\.(?:update|create|delete)/);
  assert.doesNotMatch(svc,/tx\.stockMeasurement\.(?:update|create|delete)/);
  assert.doesNotMatch(svc,/tx\.materialIssueKit\.update/);
});
test('migration is additive with uniqueness and strict source traceability',()=>{
  const sql=read('prisma/migrations/20261124193000_production_material_returns/migration.sql');
  const schema=read('prisma/schema.prisma');
  assert.match(schema,/model ProductionMaterialReturn \{/);assert.match(schema,/model ProductionMaterialReturnLine \{/);
  assert.match(sql,/ProductionMaterialReturn_active_kit_key/);assert.match(sql,/WHERE "status" IN \('REQUESTED','RECEIVED'\)/);
  assert.match(sql,/FOREIGN KEY \("sourceBatchId"\) REFERENCES "Batch"/);
  assert.match(sql,/FOREIGN KEY \("receivedBatchId"\) REFERENCES "Batch"/);
  assert.doesNotMatch(sql,/(?:DELETE FROM|DROP TABLE|ALTER TABLE "StockBalance")/i);
});
test('production and warehouse roles have separate secured pages and shell entries',()=>{
  const prod=read('app/(erp)/production/returns/page.tsx');const wh=read('app/(erp)/warehouse/production-returns/page.tsx');
  assert.match(prod,/requirePagePermission\("production\.work_order\.view"\)/);assert.match(wh,/requirePagePermission\("warehouse\.stock\.view"\)/);
  assert.match(prod,/DataScope\.ALL/);assert.match(wh,/DataScope\.ALL/);
  const shell=read('components/layout/erp-shell.tsx');
  assert.match(shell,/href: "\/production\/returns"/);assert.match(shell,/href: "\/warehouse\/production-returns"/);
  assert.match(read('app/(erp)/production/page.tsx'),/href: "\/production\/returns"/);
  assert.match(read('app/(erp)/warehouse/page.tsx'),/href:"\/warehouse\/production-returns"/);
});
test('warehouse listings cannot reveal QR before a matching physical scan',()=>{
  const svc=read('modules/production/material-return-service.ts');
  assert.match(svc,/qrCode:qrCode\?row\.qrCode:null/);
  assert.match(svc,/RETURN_QR_PATTERN\.test\(qrCode\)/);
  assert.match(read('app/api/warehouse/production-returns/route.ts'),/p\.get\("qr"\)/);
});
