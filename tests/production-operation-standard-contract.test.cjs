const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');
test('schema has paired relations and immutable version identity',()=>{
 const schema=read('prisma/schema.prisma');
 assert.match(schema,/enum ProductionStandardStatus\s*\{[\s\S]*?DRAFT[\s\S]*?ACTIVE[\s\S]*?RETIRED/);
 for(const name of ['ProductionMachine','RoutingStep']) assert.match(schema,new RegExp(`model ${name} \\{[\\s\\S]*?operationStandards ProductionOperationStandard\\[\\]`));
 assert.match(schema,/model ProductionOperationStandard \{[\s\S]*?@@unique\(\[machineId, routingStepId, version\]\)/);
});
test('migration is additive, forwards-only, no warehouse or payroll modification',()=>{
 const m=read('prisma/migrations/20261124210000_production_operation_standards/migration.sql');
 assert.match(m,/CREATE TABLE "ProductionOperationStandard"/);
 assert.match(m,/WHERE "status" = 'ACTIVE'/);
 assert.match(m,/CHECK \("goodPerHour" > 0\)/);
 assert.doesNotMatch(m,/DROP TABLE|TRUNCATE|DELETE FROM|UPDATE "Stock|ALTER TABLE "Stock|ALTER TABLE "User|DROP COLUMN/i);
});
test('API server authorization and same-origin for writes, no runtime config',()=>{
 const route=read('app/api/production/standards/route.ts');
 const approve=read('app/api/production/standards/[id]/approve/route.ts');
 assert.match(route,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
 assert.match(route,/assertSameOriginRequest\(request\)/);
 assert.match(route,/authorizeGlobalRequest\(request, "production\.work_order\.update"\)/);
 assert.match(approve,/assertSameOriginRequest\(request\)/);
 assert.match(approve,/authorizeGlobalRequest\(request, "production\.work_order\.approve"\)/);
 assert.doesNotMatch(route+approve,/export const runtime/);
});
test('service requires independent approver, serializable transaction, immutable retrospective effective time',()=>{
 const source=read('modules/production/operation-standard-service.ts');
 assert.match(source,/isolationLevel: "Serializable"/);
 assert.match(source,/record\.createdByUserId === actor/);
 assert.match(source,/status: "RETIRED"/);
 assert.match(source,/const activatedAt = new Date\(\)/);
 assert.doesNotMatch(source,/\$executeRaw|\$queryRaw|stockBalance\.(?:update|create)|payroll\./i);
});
test('navigation and page protect global view and never change management menu',()=>{
 const shell=read('components/layout/erp-shell.tsx');
 const page=read('app/(erp)/production/standards/page.tsx');
 assert.match(shell,/\/production\/standards/);
 assert.match(page,/requirePagePermission\("production\.work_order\.view"\)/);
 assert.match(page,/DataScope\.ALL/);
 assert.match(read('app/(erp)/production/page.tsx'),/\/production\/standards/);
 assert.match(shell,/Reserved for future management modules: intentionally no links/);
});
