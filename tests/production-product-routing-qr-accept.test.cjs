const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs'); const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
test('QR remains verified against either legacy STN or primary KIT before accepting',()=>{
  const s=read('modules/production/execution-service.ts');
  assert.match(s,/handoff\.qrCode !== qrCode && handoff\.kit\.qrCode !== qrCode/);
  assert.match(s,/handoff\.assignment\.operatorUserId !== actor/);
  assert.match(s,/handoff\.offeredByUserId === actor/);
  assert.match(s,/where: \{ id, status: "OFFERED" \}, data:/);
});
test('first handoff by warehouse receiver; later moves by source operator; duplicate handoffs prohibited',()=>{
  const s=read('modules/production/execution-service.ts');
  assert.match(s,/canOfferStation\(/);
  assert.match(s,/qrCode !== kit\.qrCode/);
  assert.match(s,/previous\.length !== previousStepIndex/);
  const db=read('prisma/schema.prisma');assert.match(db,/@@unique\(\[kitId, sequence\]\)/);
});
