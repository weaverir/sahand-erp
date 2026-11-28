import { DeskError } from '../sales/order-policy.ts';
import { assertApprovedRequest } from './purchase-order-policy.ts';
import { purchaseReceiptTotals, type OrderEvidence, type ReceiptEvidence } from './purchase-receipt-policy.ts';
import { parsePurchaseCommand, purchaseQuantity } from './purchase-request-policy.ts';
import { parseSupplyId } from './production-supply-progress-policy.ts';

export function parseCloseSupplyCycle(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new DeskError('درخواست نامعتبر است.',400);
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).length!==3||Object.keys(r).some(k=>!['supplyId','requestId','note'].includes(k)))throw new DeskError('فیلد نامعتبر است.',400);
  const input=parsePurchaseCommand({action:'REJECT',requestId:r.requestId,expectedRevision:1,note:r.note});
  return {supplyId:parseSupplyId(r.supplyId),requestId:input.requestId,note:input.note};
}
export type CycleEvidence=OrderEvidence['request']&{productionSupplyRequestId:string|null;supplyCycleClosedAt:Date|null;order:(Omit<OrderEvidence,'request'>&{receipts:ReceiptEvidence[]})|null};
export function supplyCycleClosure(r:CycleEvidence,actor:string,supplyId:string,now:Date){
  if(r.productionSupplyRequestId!==supplyId||r.supplyCycleClosedAt!==null)throw new DeskError('چرخه فعال مرتبط یافت نشد.');
  assertApprovedRequest(r);
  const quantity=purchaseQuantity(r.quantity.toString(),r.unit);
  if(actor===r.requestedByUserId||!actor)throw new DeskError('خاتمه چرخه باید مستقل از ثبت‌کننده درخواست باشد.',403);
  if(!r.decidedAt||!Number.isFinite(now.getTime())||now<r.decidedAt)throw new DeskError('زمان تصمیم نامعتبر است.');
  const o=r.order;
  if(!o)return {reason:'WITHDRAWN_BEFORE_ORDER',posted:'0'} as const;
  if(o.requestId!==r.id||o.unit!==r.unit||purchaseQuantity(o.quantity.toString(),o.unit)!==quantity||!o.createdByUserId||!Number.isFinite(o.createdAt.getTime())||o.createdAt<r.decidedAt||o.revision!==2||!o.decidedAt||!Number.isFinite(o.decidedAt.getTime())||o.decidedAt<o.createdAt||now<o.decidedAt||!o.decidedByUserId||o.receipts.length>500)throw new DeskError('سفارش باز یا سابقه سفارش نامعتبر است.');
  if(actor===o.createdByUserId)throw new DeskError('خاتمه چرخه باید مستقل از ثبت‌کننده سفارش خرید باشد.',403);
  if(o.status==='CANCELLED'||o.status==='REJECTED'){
    if(o.receipts.length||(o.status==='CANCELLED'?o.decidedByUserId!==o.createdByUserId:o.decidedByUserId===o.createdByUserId))throw new DeskError('سابقه سفارش لغو یا رد شده ناسازگار است.');
    return {reason:o.status,posted:'0'};
  }
  if(o.status!=='APPROVED')throw new DeskError('ابتدا سفارش خرید در جریان را تعیین تکلیف کنید.');
  const totals=purchaseReceiptTotals({...o,request:r},o.receipts);
  if(totals.remaining!==BigInt(0)||totals.pending!==BigInt(0))throw new DeskError('سفارش خرید هنوز مانده دریافت یا رسید پیش‌نویس دارد.');
  return {reason:'FULLY_RECEIVED',posted:purchaseQuantity(o.quantity.toString(),o.unit)} as const;
}
