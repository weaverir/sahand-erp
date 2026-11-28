import { assertApprovedRequest } from "./purchase-order-policy.ts";
import { purchaseQuantity } from "./purchase-request-policy.ts";
import { purchaseReceiptTotals, type OrderEvidence, type ReceiptEvidence } from "./purchase-receipt-policy.ts";
import { parseStockDecimal, formatStockDecimal } from "./stock-availability-policy.ts";

export class MrpPurchaseError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) { super(message); this.name = "MrpPurchaseError"; this.statusCode = statusCode; }
}
export const MAX_PURCHASE_REQUESTS = 30;
export const MAX_RECEIPTS_PER_ORDER = 50;
export const MRP_PURCHASE_GRANTS = ["production.work_order.view", "warehouse.stock.view", "items.items.view", "warehouse.purchase_request.view", "warehouse.purchase_order.view"] as const;
export function parseMrpPurchaseQuery(q: URLSearchParams) {
  const id = q.get("itemId");
  if ([...q.keys()].length !== 1 || !id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new MrpPurchaseError("شناسه کالا نامعتبر است.", 400);
  return id;
}
export function parseMrpPrefill(value: string | null): string | undefined {
  if (value === null) return undefined;
  if (!value.trim() || value !== value.trim() || value.length > 128 || /[\x00-\x1f\x7f]/.test(value)) throw new MrpPurchaseError("کد پیشنهادی کالا نامعتبر است.", 400);
  return value;
}
type Item = { id: string; sku: string; baseUnit: string; isActive: boolean };
type RequestRow = OrderEvidence["request"] & { order: (Omit<OrderEvidence, "request"> & { receipts: ReceiptEvidence[] }) | null };
function fail(): never { throw new MrpPurchaseError("سوابق خرید ناسازگار یا خارج از سقف بررسی است؛ پیش از ثبت درخواست، بررسی دستی لازم است."); }
function exact(q: { toString(): string }, unit: string) { return parseStockDecimal(purchaseQuantity(q.toString(), unit)); }
export type PurchaseExclusionStage = "PENDING_REQUEST" | "APPROVED_REQUEST" | "PENDING_ORDER";
export function summarizeMrpPurchases(item: Item, rows: RequestRow[], excludeRequestId?: string, excludeStage: PurchaseExclusionStage = "PENDING_REQUEST") {
  if (!item.isActive || rows.length > MAX_PURCHASE_REQUESTS) fail();
  let pendingRequest = BigInt(0), approvedRequest = BigInt(0), pendingOrder = BigInt(0), approvedRemaining = BigInt(0), draftReceipt = BigInt(0);
  const seen = new Set<string>();
  let excluded = false;
  for (const r of rows) {
    if (seen.has(r.id) || r.itemId !== item.id || r.itemSku !== item.sku || r.unit !== item.baseUnit || r.item.sku !== item.sku || r.item.baseUnit !== item.baseUnit || !r.item.isActive || !r.supplier.isActive || r.supplier.code !== r.supplierCode) fail();
    seen.add(r.id);
    const qty = exact(r.quantity, r.unit);
    if (r.status === "PENDING") {
      if (r.revision !== 1 || r.decidedByUserId || r.decidedAt || r.order || !r.requestedByUserId || !Number.isFinite(r.createdAt.getTime())) fail();
      if (r.id === excludeRequestId && excludeStage === "PENDING_REQUEST") excluded = true;
      else pendingRequest += qty;
      continue;
    }
    assertApprovedRequest(r);
    const o = r.order;
    if (!o) {
      if (r.id === excludeRequestId && excludeStage === "APPROVED_REQUEST") excluded = true;
      else approvedRequest += qty;
      continue;
    }
    if (o.requestId !== r.id || o.unit !== r.unit || exact(o.quantity, o.unit) !== qty || !o.createdByUserId || !Number.isFinite(o.createdAt.getTime()) || (!r.decidedAt || o.createdAt < r.decidedAt)) fail();
    if (o.receipts.length > MAX_RECEIPTS_PER_ORDER) fail();
    if (o.status === "PENDING") {
      if (o.revision !== 1 || o.decidedByUserId || o.decidedAt || o.receipts.length) fail();
      if (r.id === excludeRequestId && excludeStage === "PENDING_ORDER") excluded = true;
      else pendingOrder += qty;
    } else if (o.status === "APPROVED") {
      const totals = purchaseReceiptTotals({ ...o, request: r }, o.receipts);
      approvedRemaining += totals.remaining;
      draftReceipt += totals.pending;
    } else fail();
  }
  if (excludeRequestId !== undefined && !excluded) fail();
  return { pendingRequest: formatStockDecimal(pendingRequest), approvedRequest: formatStockDecimal(approvedRequest), pendingOrder: formatStockDecimal(pendingOrder), approvedRemaining: formatStockDecimal(approvedRemaining), draftReceipt: formatStockDecimal(draftReceipt) };
}
