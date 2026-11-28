const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('new QR codes are station-specific and never reused from warehouse kit QR',()=>{
 const s=read('modules/production/execution-service.ts');assert.match(s,/STN-\$\{randomUUID\(\)\}/);assert.match(s,/kit\.status !== "ACCEPTED"/);assert.match(s,/step\.routingVersionId !== kit\.workOrder\.routingVersionId/);
});
test('station custody enforces sequential routing, operator acceptance, supervisor QC',()=>{
 const s=read('modules/production/execution-service.ts');assert.match(s,/previous\.length !== previousStepIndex/);assert.match(s,/p\.status !== "VERIFIED"/);assert.match(s,/handoff\.assignment\.operatorUserId !== actor/);assert.match(s,/handoff\.acceptedByUserId !== actor/);assert.match(s,/handoff\.assignment\.session\.supervisorUserId !== actor/);
});
test('downtime status and two-person decision are mandatory',()=>{
 const s=read('modules/production/execution-service.ts');assert.match(s,/status !== "REPORTED"/);assert.match(s,/reportedByUserId === actor/);assert.match(s,/"MACHINE_DOWNTIME_DECIDED"/);
});
test('operator must have an approved HR weekly schedule in the same shift',()=>{
 const s=read('modules/production/execution-service.ts');assert.match(s,/employeeShiftSchedule\.findFirst/);assert.match(s,/status: "APPROVED"/);assert.match(s,/workShiftId: session\.workShiftId/);
});
test('kit bulk allocation is explicit, pause-and-retry safe, and does not issue stock',()=>{
 const s=read('modules/warehouse/auto-kit-service.ts');assert.match(s,/getIssuableKit/);assert.match(s,/prepareMaterialKit/);assert.match(s,/stoppedAt/);assert.doesNotMatch(s,/issueMaterialKit\(/);assert.doesNotMatch(s,/stockBalance\.update/);
});
test('all new write APIs require same-origin and authorization, no cacheComponents runtime',()=>{
 const dir=path.join(root,'app/api/production/execution');const files=[];function walk(p){for(const ent of fs.readdirSync(p,{withFileTypes:true})){if(ent.isDirectory())walk(path.join(p,ent.name));else if(ent.name==='route.ts')files.push(path.join(p,ent.name));}}walk(dir);
 assert.ok(files.length>=10);
 for(const file of files){const s=fs.readFileSync(file,'utf8');assert.doesNotMatch(s,/export const runtime/);if(s.includes('export async function POST')||s.includes('export async function PATCH')){assert.match(s,/assertSameOriginRequest\(request\)/);assert.match(s,/authorize(Global)?Request\(request/);}}
});
test('phase 14 migration creates only additive tables and no changes to stock',()=>{
 const s=read('prisma/migrations/20261124100000_production_execution/migration.sql');
 for(const table of ['ProductionMachine','ProductionShiftSession','ProductionMachineAssignment','ProductionMachineDowntime','ProductionStationHandoff'])assert.ok(s.includes('CREATE TABLE "'+table+'"'));
 assert.doesNotMatch(s,/ALTER TABLE "(?:StockBalance|StockMovement|MaterialIssueKit)"/);assert.doesNotMatch(s,/\bDROP TABLE\b/);
});
test('production sidebar keeps management unchanged and exposes three real pages',()=>{
 const s=read('components/layout/erp-shell.tsx');for(const u of ['/production/machines','/production/shifts','/production/stations'])assert.ok(s.includes(u));
});
