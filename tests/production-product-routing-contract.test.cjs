const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..'); const read=(p)=>fs.readFileSync(path.join(root,p),'utf8');
test('additive routing migration preserves existing orders and historical routes',()=>{
  const sql=read('prisma/migrations/20261124222000_product_routing_transfer_rules/migration.sql');
  assert.match(sql,/ALTER TABLE "RoutingStep" ADD COLUMN "inputUnit"/);
  assert.match(sql,/ALTER TABLE "RoutingStep" ADD COLUMN "outputUnit"/);
  assert.match(sql,/ALTER TABLE "RoutingStep" ADD COLUMN "incomingMultiplier"/);
  assert.doesNotMatch(sql,/\bDROP\b|ALTER TABLE "(?:WorkOrder|MaterialIssueKit|StockBalance|StockMovement)"/);
  const schema=read('prisma/schema.prisma');
  for(const field of ['inputUnit UnitOfMeasure?','outputUnit UnitOfMeasure?','incomingMultiplier Decimal?'])assert.ok(schema.includes(field));
});
test('API separates global view, draft and independent approval and uses same-origin',()=>{
  const list=read('app/api/production/routings/route.ts'); const approve=read('app/api/production/routings/[id]/approve/route.ts');
  assert.match(list,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
  assert.match(list,/authorizeGlobalRequest\(request, "production\.work_order\.update"\)/);
  assert.match(list,/assertSameOriginRequest\(request\)/);
  assert.match(approve,/authorizeGlobalRequest\(request, "production\.work_order\.approve"\)/);
  assert.match(approve,/assertSameOriginRequest\(request\)/);
  assert.doesNotMatch(list+approve,/export const runtime/);
});
test('new routing versions freeze at creation, approval is independent and serializable',()=>{
  const service=read('modules/production/routing-service.ts');
  assert.match(service,/createdByUserId: actor/);
  assert.match(service,/row\.createdByUserId === actor/);
  assert.match(service,/isolationLevel: "Serializable"/);
  assert.match(service,/status: "OBSOLETE"/);
  assert.match(service,/status: "APPROVED"/);
  assert.doesNotMatch(service,/routingStep\.update|routingStep\.delete/);
});
test('KIT-QR acceptance updates on stable handoff ID after checking KIT ownership, not STN QR',()=>{
  const service=read('modules/production/execution-service.ts');
  assert.match(service,/handoff\.kit\.qrCode !== qrCode/);
  assert.match(service,/where: \{ id, status: "OFFERED" \}/);
  assert.doesNotMatch(service,/where: \{ id, status: "OFFERED", qrCode \}/);
});
test('offering next step is gated on signed reports, historical routing and server-validated units',()=>{
  const service=read('modules/production/execution-service.ts');
  assert.match(service,/signedIds\.has\(p\.id\)/);
  assert.match(service,/step\.routingVersionId !== kit\.workOrder\.routingVersionId/);
  assert.match(service,/exactTransfer\(/);
  assert.match(service,/assertRoutingUnits\(/);
  assert.match(service,/targetFinishedPieces/);
  assert.match(service,/p\.status !== "VERIFIED"/);
});
test('scan UI and API derive units and next quantity from approved routing, and no extra QR printed',()=>{
  const api=read('app/api/production/execution/scan/route.ts');const ui=read('app/(erp)/production/stations/scan/scan-client.tsx');
  assert.match(api,/exactTransfer\(/);
  assert.match(ui,/data\.nextStep\?\.outputUnit/);
  assert.match(ui,/scan\.nextStep\.inputUnit/);
  assert.match(ui,/scan\.nextStep\.outputUnit/);
  assert.doesNotMatch(ui,/QRCode\.toDataURL/);
});
test('navigation is production only, management remains reserved',()=>{
  const shell=read('components/layout/erp-shell.tsx');
  const main=read('app/(erp)/production/page.tsx');
  assert.match(shell,/href: "\/production\/routings"/);
  assert.match(main,/href: "\/production\/routings"/);
  assert.match(read('app/(erp)/production/routings/page.tsx'),/DataScope\.ALL/);
});
