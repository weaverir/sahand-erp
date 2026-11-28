const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'..');const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('measurement API uses origin guard and separate creator/reviewer global permissions',()=>{
 const a=read('app/api/warehouse/measurements/route.ts'), b=read('app/api/warehouse/measurements/[id]/decision/route.ts');
 assert.match(a,/assertSameOriginRequest\(request\)/);assert.match(a,/warehouse.goods_receipt.create/);
 assert.match(b,/assertSameOriginRequest\(request\)/);assert.match(b,/warehouse.goods_receipt.approve/);
 assert.doesNotMatch(a+b,/export const runtime/);
});
test('measurement decisions are serializable and require independent reviewer and unchanged book snapshot',()=>{
 const s=read('modules/warehouse/stock-measurement-service.ts');
 assert.match(s,/isolationLevel: "Serializable"/);
 assert.match(s,/row.measuredByUserId===actorId/);
 assert.match(s,/b.updatedAt.getTime\(\)!==row.balanceUpdatedAt.getTime\(\)/);
 assert.match(s,/stockReservation.count/);
 assert.match(s,/STOCK_MEASUREMENT_DECIDED/);
});
test('issued measured kits debit certificate and ledger atomically, prepared kits never debit either',()=>{
 const s=read('modules/warehouse/material-kit-service.ts');const before=s.split('export async function prepareMaterialKit')[1].split('export async function issueMaterialKit')[0];
 const issued=s.split('export async function issueMaterialKit')[1].split('export async function acceptMaterialKit')[0];
 assert.doesNotMatch(before,/stockMeasurement.updateMany/);assert.doesNotMatch(before,/stockBalance.updateMany/);
 assert.match(issued,/stockMeasurement.updateMany/);assert.match(issued,/stockBalance.updateMany/);assert.match(issued,/verifiedMeasurementRemaining/);
});
test('new migration only creates evidence ledger and is partially unique per active balance',()=>{
 const sql=read('prisma/migrations/20261124160000_measured_stock_certificates/migration.sql');
 assert.match(sql,/CREATE TABLE "StockMeasurement"/);assert.match(sql,/StockMeasurement_open_balance_key/);assert.match(sql,/WHERE "status" IN \('PENDING','APPROVED'\)/);
 assert.doesNotMatch(sql,/ALTER TABLE "(?:StockBalance|Batch|MaterialIssueKit)"/);assert.doesNotMatch(sql,/\bDROP TABLE\b/);
});
test('warehouse menu and landing expose measurement workflow, management remains reserved',()=>{
 const nav=read('components/layout/erp-shell.tsx');assert.match(nav,/\/warehouse\/measurements/);
 assert.match(read('app/(erp)/warehouse/page.tsx'),/\/warehouse\/measurements/);
});
