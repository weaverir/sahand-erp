import { previewMrp, type MrpPreviewInput, type MrpPreviewLine } from "../mrp/mrp-preview.ts";
import { PurchaseError, parsePurchaseCommand, purchaseQuantity } from "./purchase-request-policy.ts";
import { parseStockDecimal } from "./stock-availability-policy.ts";

export function parseWorkOrderNumber(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) throw new PurchaseError("شماره دستور تولید نامعتبر است.",400);
  return value;
}
export function parseWorkOrderPurchaseQuery(query: URLSearchParams) {
  if ([...query.keys()].length !== 1) throw new PurchaseError("فیلتر نامعتبر است.",400);
  return parseWorkOrderNumber(query.get("orderNumber"));
}
export function parseLinkedPurchase(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new PurchaseError("درخواست نامعتبر است.",400);
  const { workOrderId, expectedBomVersionId, expectedShortage, ...command } = raw as Record<string,unknown>;
  if (typeof workOrderId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(workOrderId) || typeof expectedBomVersionId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(expectedBomVersionId)) throw new PurchaseError("شناسه دستور یا BOM نامعتبر است.",400);
  const input = parsePurchaseCommand(command);
  if (input.action !== "REQUEST") throw new PurchaseError("فقط ثبت درخواست مجاز است.",400);
  return {workOrderId, expectedBomVersionId, expectedShortage:purchaseQuantity(expectedShortage,"METER"), input};
}
export type OrderEvidence = {id:string; orderNumber:string; status:string; productProfileId:string; bomVersionId:string; plannedQuantity:{toString():string}; actualStartAt:Date|null; actualEndAt:Date|null; productProfile:{itemId:string;item:{isActive:boolean;itemType:string;baseUnit:string}}; bomVersion:{productProfileId:string;status:string}; _count:{productionRuns:number;materialKits:number;productionShiftSessions:number}};
export function assertPlanningOrder(order:OrderEvidence) {
  if (!["PLANNED","RELEASED"].includes(order.status) || order.actualStartAt || order.actualEndAt || order._count.productionRuns || order._count.materialKits || order._count.productionShiftSessions || !order.productProfile.item.isActive || order.productProfile.item.itemType!=="FINISHED_GOOD" || order.bomVersion.productProfileId!==order.productProfileId || order.bomVersion.status!=="APPROVED") throw new PurchaseError("فقط دستور تولید برنامه‌ریزی‌شده یا آزادشده بدون سابقه اجرا و با BOM تأییدشده قابل بررسی است.");
  return purchaseQuantity(order.plannedQuantity.toString(),order.productProfile.item.baseUnit);
}
export function planWorkOrderNeed(order:OrderEvidence,snapshot:MrpPreviewInput) {
  const plannedQuantity=assertPlanningOrder(order);
  const itemId=order.productProfile.itemId;
  if(snapshot.orderLines.length!==1 || snapshot.orderLines[0].itemId!==itemId || snapshot.orderLines[0].quantity!==plannedQuantity) throw new PurchaseError("مقدار برنامه با تصویر MRP سازگار نیست.");
  const now=new Date(snapshot.asOf);
  const effective=snapshot.boms.filter(b=>b.status==="APPROVED"&&(!b.effectiveFrom||new Date(b.effectiveFrom)<=now)&&(!b.effectiveUntil||new Date(b.effectiveUntil)>=now));
  const roots=effective.filter(b=>b.productItemId===itemId);
  if(roots.length!==1 || roots[0].versionId!==order.bomVersionId) throw new PurchaseError("BOM دستور تولید با نسخه مؤثر فعلی مطابقت ندارد.");
  // A real work order is a plan to manufacture its whole target, not a sales demand
  // that can be fulfilled from already finished stock. Preserve normal netting for components.
  let result: ReturnType<typeof previewMrp>;
  try { result=previewMrp({...snapshot,stock:snapshot.stock.filter(row=>row.itemId!==itemId)}); }
  catch { throw new PurchaseError("اطلاعات MRP ناسازگار است؛ بررسی دستی لازم است."); }
  if (!result.complete || result.issues.length) throw new PurchaseError("MRP کامل نیست؛ ثبت خرید از این دستور مجاز نیست.");
  const lines=result.lines.filter(line=>line.type==="BUY"&&line.uncovered!=="0");
  for(const line of lines)purchaseQuantity(line.uncovered,line.baseUnit);
  const bomVersions=effective.filter(b=>result.lines.some(line=>line.itemId===b.productItemId&&line.type==="MAKE"&&line.uncovered!=="0")).map(b=>({itemId:b.productItemId,versionId:b.versionId}));
  return {orderId:order.id,orderNumber:order.orderNumber,bomVersionId:order.bomVersionId,plannedQuantity,asOf:snapshot.asOf,lines,bomVersions};
}
export function validateLinkedNeed(line:MrpPreviewLine|undefined,unit:string,quantity:string,expectedShortage:string,duplicate:boolean) {
  if(duplicate)throw new PurchaseError("برای این کالا و دستور تولید، درخواست در انتظار یا تأییدشده وجود دارد.");
  if(!line || line.type!=="BUY" || line.baseUnit!==unit)throw new PurchaseError("کمبود معتبر خرید برای این کالا وجود ندارد.");
  if(purchaseQuantity(line.uncovered,unit)!==purchaseQuantity(expectedShortage,unit))throw new PurchaseError("کمبود تغییر کرده است؛ دوباره محاسبه کنید.");
  if(parseStockDecimal(purchaseQuantity(quantity,unit))>parseStockDecimal(line.uncovered))throw new PurchaseError("مقدار خرید بیشتر از کمبود محاسبه‌شده است.");
  return line;
}
