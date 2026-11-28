const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
test('warehouse receipt writes require origin and separate create/approval permissions',()=>{
 const create=read('app/api/warehouse/receipts/route.ts');
 const post=read('app/api/warehouse/receipts/[id]/post/route.ts');
 assert.match(create,/assertSameOriginRequest\(request\)/);
 assert.match(create,/warehouse\.goods_receipt\.create/);
 assert.match(post,/assertSameOriginRequest\(request\)/);
 assert.match(post,/warehouse\.goods_receipt\.approve/);
 assert.doesNotMatch(create+post,/export const runtime/);
});
test('draft writes no stock balance; posting requires SERIALIZABLE and quarantines',()=>{
 const s=read('modules/warehouse/goods-receipt-service.ts');
 const draft=s.split('export async function createSupplierReceiptDraft')[1].split('export async function postSupplierReceipt')[0];
 assert.doesNotMatch(draft,/stockBalance\.(create|update|upsert)/);
 assert.match(s,/isolationLevel: "Serializable"/);
 assert.match(s,/where: \{ id, status: "DRAFT" \}/);
 assert.match(s,/status: "QUARANTINE"/);
 assert.match(s,/GOODS_RECEIPT_POSTED/);
 assert.doesNotMatch(s,/\$executeRaw|\$queryRaw/);
});
test('warehouse shell links receipt and kit preview, management remains empty',()=>{
 const shell=read('components/layout/erp-shell.tsx');
 assert.match(shell,/href: "\/warehouse\/receipts"/);
 assert.match(shell,/href: "\/warehouse\/issue-plan"/);
 assert.match(shell,/بخش مدیریت فعلاً بدون زیرمنو است/);
});
test('production issue plan only exposes GET with global authorizations',()=>{
 const s=read('app/api/production/material-issue/plan/route.ts');
 assert.match(s,/export async function GET/);
 assert.match(s,/production\.work_order\.view/);
 assert.match(s,/warehouse\.stock\.view/);
 assert.doesNotMatch(s,/function POST|\.create\(|\.update\(/);
});
