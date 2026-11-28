import { assertApprovedRequest } from "./purchase-order-policy.ts";
import { purchaseQuantity } from "./purchase-request-policy.ts";
import { parseStockDecimal, formatStockDecimal } from "./stock-availability-policy.ts";

export class PurchaseReceiptError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) { super(message); this.name = "PurchaseReceiptError"; this.statusCode = statusCode; }
}
function fail(message: string, statusCode = 409): never { throw new PurchaseReceiptError(message, statusCode); }
export function isPurchaseOrderId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
}
export function parsePurchaseReceiptId(value: unknown): string {
  if (!isPurchaseOrderId(value)) fail("شناسه سفارش خرید نامعتبر است.", 400);
  return value;
}
type RequestEvidence = Parameters<typeof assertApprovedRequest>[0] & { id: string; itemId: string; supplierId: string; quantity: { toString(): string } };
export type OrderEvidence = {
  requestId: string; status: string; revision: number; unit: string; quantity: { toString(): string };
  createdByUserId: string; decidedByUserId: string | null; createdAt: Date; decidedAt: Date | null; request: RequestEvidence;
};
export type ReceiptEvidence = {
  id: string; supplierId: string; status: string; purchaseReceiptCreatedByUserId: string | null;
  lines: { itemId: string; quantity: { toString(): string } }[];
};
function exact(value: { toString(): string }, unit: string): bigint {
  try { return parseStockDecimal(purchaseQuantity(value.toString(), unit)); }
  catch { return fail("مقدار یا واحد سفارش و رسید نامعتبر است."); }
}
export function assertReceivableOrder(order: OrderEvidence): bigint {
  if (order.status !== "APPROVED" || order.revision !== 2 || !order.decidedByUserId || order.decidedByUserId === order.createdByUserId || !order.decidedAt || !Number.isFinite(order.createdAt.getTime()) || !Number.isFinite(order.decidedAt.getTime()) || order.decidedAt < order.createdAt || order.requestId !== order.request.id) fail("سفارش دارای تأیید مستقل معتبر نیست.");
  try { assertApprovedRequest(order.request); } catch { fail("درخواست مبدأ یا اطلاعات فعلی کالا و تأمین‌کننده معتبر نیست."); }
  const quantity = exact(order.quantity, order.unit);
  if (order.unit !== order.request.unit || quantity !== exact(order.request.quantity, order.request.unit)) fail("مقدار یا واحد سفارش با درخواست مبدأ مطابقت ندارد.");
  return quantity;
}
export function receiptAmount(order: OrderEvidence, supplierId: string, lines: ReceiptEvidence["lines"]): bigint {
  if (supplierId !== order.request.supplierId || !lines.length || lines.length > 30) fail("تأمین‌کننده یا ردیف‌های رسید با سفارش مطابقت ندارد.");
  let total = BigInt(0);
  for (const line of lines) {
    if (line.itemId !== order.request.itemId) fail("تمام ردیف‌های رسید باید متعلق به کالای سفارش باشند.");
    total += exact(line.quantity, order.unit);
  }
  return total;
}
export function purchaseReceiptTotals(order: OrderEvidence, receipts: ReceiptEvidence[]) {
  const ordered = assertReceivableOrder(order);
  if (receipts.length > 500) fail("تعداد رسیدهای فعال سفارش بیش از سقف بررسی است؛ بررسی مدیریتی لازم است.");
  let posted = BigInt(0), pending = BigInt(0);
  const seen = new Set<string>();
  for (const r of receipts) {
    if (seen.has(r.id) || !r.purchaseReceiptCreatedByUserId || !["DRAFT", "POSTED"].includes(r.status)) fail("سوابق رسید سفارش نامعتبر است.");
    seen.add(r.id);
    const amount = receiptAmount(order, r.supplierId, r.lines);
    if (r.status === "POSTED") posted += amount; else pending += amount;
  }
  if (posted + pending > ordered) fail("جمع رسیدهای قطعی و پیش‌نویس از مقدار سفارش بیشتر است؛ بررسی لازم است.");
  return { ordered, posted, pending, remaining: ordered - posted, free: ordered - posted - pending };
}
export function assertNewPurchaseReceipt(order: OrderEvidence, receipts: ReceiptEvidence[], supplierId: string, lines: ReceiptEvidence["lines"]) {
  const totals = purchaseReceiptTotals(order, receipts);
  if (receipts.length >= 500 || receiptAmount(order, supplierId, lines) > totals.free) fail("مقدار رسید از مانده آزاد سفارش بیشتر است یا سقف تعداد رسیدها تکمیل شده است.");
}
export function assertLinkedPosting(order: OrderEvidence, receipts: ReceiptEvidence[], id: string, actor: string) {
  const totals = purchaseReceiptTotals(order, receipts);
  const r = receipts.find(row => row.id === id);
  if (!r || r.status !== "DRAFT") fail("پیش‌نویس متصل به سفارش یافت نشد.");
  if (r.purchaseReceiptCreatedByUserId === actor) fail("تأیید رسید سفارش باید مستقل از ثبت‌کننده رسید باشد.", 403);
  return totals;
}
export function serializePurchaseReceiptTotals(totals: ReturnType<typeof purchaseReceiptTotals>) {
  return { ordered: formatStockDecimal(totals.ordered), posted: formatStockDecimal(totals.posted), pending: formatStockDecimal(totals.pending), remaining: formatStockDecimal(totals.remaining), free: formatStockDecimal(totals.free) };
}
export function parseCancelReceipt(raw: unknown): string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).length !== 1 || !("note" in raw) || typeof raw.note !== "string" || raw.note.trim().length < 3 || raw.note.trim().length > 500) fail("دلیل لغو باید ۳ تا ۵۰۰ نویسه باشد.", 400);
  return raw.note.trim();
}
