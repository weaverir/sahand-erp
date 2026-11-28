const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const r=path.join(__dirname,'..');const read=p=>fs.readFileSync(path.join(r,p),'utf8');
test('kit POST and issue/cancel/accept require origin and distinct server-side permission',()=>{
  for(const name of ['route.ts','[id]/issue/route.ts','[id]/cancel/route.ts','[id]/accept/route.ts']){
    const file=read(`app/api/warehouse/material-kits/${name}`);assert.match(file,/assertSameOriginRequest\(request\)/);assert.match(file,/authorize(Global)?Request\(request,/);
  }
});
test('stock mutation only occurs during serializable ISSUE and never while preparing',()=>{
  const file=read('modules/warehouse/material-kit-service.ts');
  assert.match(file,/isolationLevel: "Serializable"/);
  const prepare=file.split('export async function prepareMaterialKit')[1].split('export async function issueMaterialKit')[0];
  assert.doesNotMatch(prepare,/stockBalance\.(update|upsert|create|delete)/);
  assert.match(prepare,/stockReservation\.create/);
  const issue=file.split('export async function issueMaterialKit')[1].split('export async function acceptMaterialKit')[0];
  assert.match(issue,/stockBalance\.updateMany/);assert.match(issue,/stockReservation\.updateMany/);assert.match(issue,/stockMovement\.create/);
  assert.match(issue,/status:"POSTED"/);
  assert.match(issue,/receiverUserId===actorUserId/);
});
test('scan checks receiver identity rather than treating QR as permission',()=>{
  const file=read('modules/warehouse/material-kit-service.ts');assert.match(file,/where: \{ qrCode, receiverUserId: userId \}/);assert.match(file,/where:\{id,receiverUserId:actorUserId,qrCode\}/);
  assert.match(read('app/api/warehouse/material-kits/[id]/accept/route.ts'),/authorizeRequest\(request,"production.work_order.view"\)/);
});
test('schema and migration have active-sequence uniqueness, immutable historical issue lines and approval references',()=>{
  const schema=read('prisma/schema.prisma');const sql=read('prisma/migrations/20261123143000_material_issue_kits/migration.sql');
  assert.match(schema,/model MaterialIssueKit \{/);assert.match(schema,/model MaterialIssueKitLine \{/);
  assert.match(sql,/MaterialIssueKit_active_sequence_key/);assert.match(sql,/WHERE "status" <> 'CANCELLED'/);
  assert.match(sql,/MaterialIssueKitLine_reservationId_fkey/);
});
test('menu and landing integrate new route without filling management',()=>{
  const nav=read('components/layout/erp-shell.tsx');assert.match(nav,/\/warehouse\/material-kits/);assert.match(read('app/(erp)/warehouse/page.tsx'),/\/warehouse\/material-kits/);
  const section=nav.split('const warehouseNavigation:')[1].split('const accountingNavigation:')[0];assert.match(section,/حواله و تحویل QR/);
});
