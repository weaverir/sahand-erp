import { DeskError } from '../sales/order-policy.ts';
import { parseSupplyId } from './production-supply-progress-policy.ts';
import { parsePurchaseCommand, purchaseQuantity } from './purchase-request-policy.ts';
import { parseStockDecimal } from './stock-availability-policy.ts';

export function parseSupplyPurchase(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new DeskError('درخواست نامعتبر است.',400);
  const r=raw as Record<string,unknown>;
  if(Object.keys(r).some(k=>!['supplyId','requestId','sku','supplierCode','expectedShortage','note'].includes(k)))throw new DeskError('فیلد ناشناخته است.',400);
  const supplyId=parseSupplyId(r.supplyId);
  const input=parsePurchaseCommand({action:'REQUEST',requestId:r.requestId,sku:r.sku,supplierCode:r.supplierCode,quantity:r.expectedShortage,note:r.note});
  if(input.action!=='REQUEST')throw new DeskError('عملیات نامعتبر است.',400);
  return {supplyId,input};
}
export type PurchaseTotals={pendingRequest:string;approvedRequest:string;pendingOrder:string;approvedRemaining:string;draftReceipt:string};
export type SupplyPurchaseSnapshot={id:string;itemId:string;sku:string;unit:string;status:string;shortage:string;purchase:PurchaseTotals};
export function supplyPurchaseBlock(progress:SupplyPurchaseSnapshot,linked:boolean):string|null{
  if(linked)return 'برای این درخواست تأمین، درخواست خرید در انتظار یا تأییدشده وجود دارد؛ ابتدا همان سند را بررسی کنید.';
  if(progress.status!=='SHORTAGE'||parseStockDecimal(progress.shortage)===BigInt(0))return 'کسری جاری برای خرید وجود ندارد؛ تکمیل رزرو را بررسی کنید.';
  const p=progress.purchase;
  if([p.pendingRequest,p.approvedRequest,p.pendingOrder,p.approvedRemaining,p.draftReceipt].some(v=>parseStockDecimal(v)>BigInt(0)))return 'برای این کالا خرید در جریان وجود دارد؛ قبل از درخواست جدید، تعیین تکلیف خریدهای موجود لازم است.';
  return null;
}
export function validateSupplyPurchase(progress:SupplyPurchaseSnapshot,command:{sku:string;quantity:string},itemId:string,unit:string,linked:boolean){
  if(progress.itemId!==itemId||progress.sku!==command.sku||progress.unit!==unit)throw new DeskError('کالا یا واحد درخواست تأمین تغییر کرده است.');
  const block=supplyPurchaseBlock(progress,linked);if(block)throw new DeskError(block);
  if(purchaseQuantity(command.quantity,unit)!==purchaseQuantity(progress.shortage,unit))throw new DeskError('کسری جاری تغییر کرده است؛ صفحه را دوباره باز کنید.');
}
export function parseSupplySupplierSearch(value:unknown):string{
  if(value===undefined)return '';
  if(typeof value!=='string'||value.length>80||/[\x00-\x1f\x7f]/.test(value))throw new DeskError('جست‌وجوی تأمین‌کننده نامعتبر است.',400);
  return value.trim();
}
