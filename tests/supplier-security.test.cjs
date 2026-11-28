const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');

test('supplier APIs require global permission and same-origin for writes',()=>{
  const list=read('app/api/warehouse/suppliers/route.ts');
  const update=read('app/api/warehouse/suppliers/[id]/route.ts');
  assert.match(list,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.create"\)/);
  assert.match(update,/authorizeGlobalRequest\(request, "warehouse\.goods_receipt\.create"\)/);
  assert.match(list,/assertSameOriginRequest\(request\)/);
  assert.match(update,/assertSameOriginRequest\(request\)/);
  assert.match(list,/export async function GET/);
  assert.match(list,/export async function POST/);
  assert.match(update,/export async function PATCH/);
  assert.doesNotMatch(list+update,/export async function DELETE|export const runtime/);
  assert.match(list+update,/private, no-store/);
});
test('supplier data change is auditable and history-preserving',()=>{
  const service=read('modules/warehouse/supplier-service.ts');
  assert.match(service,/SUPPLIER_CREATED/);
  assert.match(service,/SUPPLIER_UPDATED/);
  assert.match(service,/expectedUpdatedAt/);
  assert.match(service,/status: "DRAFT"/);
  assert.match(service,/tx\.goodsReceipt\.count/);
  assert.match(service,/isolationLevel: "Serializable"/);
  assert.doesNotMatch(service,/supplier\.delete|deleteMany|stockBalance\.(upsert|update|create)|\$executeRaw|\$queryRaw/);
});
test('sidebar and warehouse landing connect supplier management with reserved management section',()=>{
  const shell=read('components/layout/erp-shell.tsx');
  const landing=read('app/(erp)/warehouse/page.tsx');
  assert.match(shell,/href: "\/warehouse\/suppliers"/);
  assert.match(shell,/بخش مدیریت فعلاً بدون زیرمنو است/);
  assert.match(landing,/href: "\/warehouse\/suppliers"/);
  const page=read('app/(erp)/warehouse/suppliers/page.tsx');
  assert.match(page,/requirePagePermission\("warehouse\.goods_receipt\.create"\)/);
  assert.match(page,/DataScope\.ALL/);
});
test('inline supplier editor stays in receipt form and auto-selects without resetting draft',()=>{
  const receipt=read('app/(erp)/warehouse/receipts/receipt-client.tsx');
  const editor=read('components/warehouse/supplier-editor.tsx');
  assert.match(receipt,/function supplierCreated/);
  assert.match(receipt,/setSupplierId\(supplier\.id\)/);
  assert.match(receipt,/setReferences\(current =>/);
  assert.match(receipt,/onSaved=\{supplierCreated\}/);
  assert.match(editor,/createPortal\(/);
  assert.match(editor,/event\.stopPropagation\(\)/);
  assert.doesNotMatch(receipt.split('function supplierCreated')[1].split('const updateLine')[0],/setLines\(|setReceiptNumber\(|setNotes\(/);
});
