const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('read-only GET API requires global authorization and strict bounded date filters',()=>{
 const api=read('app/api/production/overview/route.ts');
 assert.match(api,/export async function GET/);
 assert.doesNotMatch(api,/export async function (?:POST|PATCH|PUT|DELETE)|export const runtime/);
 assert.match(api,/authorizeGlobalRequest\(request, "production\.work_order\.view"\)/);
 assert.match(api,/params\.getAll\("days"\)\.length > 1/);
 assert.match(api,/"7", "30", "90"/);
 assert.match(api,/private, no-store/);
});
test('data service only reads and has hard caps on verified sources',()=>{
 const src=read('modules/production/production-overview-service.ts');
 assert.match(src,/getOperationStandardOverview\(days\)/);
 assert.match(src,/status: "CONFIRMED"/);
 assert.match(src,/status: "VERIFIED"/);
 assert.match(src,/take: 81/);
 assert.match(src,/take: 501/);
 assert.doesNotMatch(src,/\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\(/);
 assert.doesNotMatch(src,/\$executeRaw|\$queryRaw|payroll|salary/i);
});
test('new page protects all-scope global view and production nav only',()=>{
 const page=read('app/(erp)/production/overview/page.tsx');
 const nav=read('components/layout/erp-shell.tsx');
 assert.match(page,/requirePagePermission\("production\.work_order\.view"\)/);
 assert.match(page,/DataScope\.ALL/);
 assert.match(nav,/\/production\/overview/);
 assert.match(read('app/(erp)/production/page.tsx'),/\/production\/overview/);
 assert.match(nav,/Reserved for future management modules: intentionally no links/);
});
test('material budget is explicitly not confused with returned stock or unadjusted BOM',()=>{
 const src=read('modules/production/production-overview-policy.ts');
 const ui=read('app/(erp)/production/overview/production-overview-client.tsx');
 assert.match(src,/complete/);
 assert.match(src,/allocated/);
 assert.match(ui,/مانده محاسباتی/);
 assert.match(ui,/موجودی قابل فروش نیست/);
 assert.match(ui,/تخصیص با پرت BOM/);
});
