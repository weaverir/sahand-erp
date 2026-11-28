/** Strict pure validation for supplier goods receipts. No stock mutation here. */
import { isPurchaseOrderId } from "./purchase-receipt-policy.ts";
import { parseStockDecimal, formatStockDecimal } from "./stock-availability-policy.ts";

export type ReceiptLineInput = {
  itemId: string;
  batchNumber: string;
  quantity: string;
  unitCost?: string;
};
export type ReceiptDraftInput = {
  purchaseOrderRequestId?: string;
  receiptNumber: string;
  supplierId: string;
  destinationLocationId: string;
  description?: string;
  lines: ReceiptLineInput[];
};
type ParseResult = { ok: true; value: ReceiptDraftInput } | { ok: false; error: string };
const identifier = /^[a-zA-Z0-9_-]{3,64}$/;
const batchIdentifier = /^[a-zA-Z0-9_-]{1,64}$/;
const identity = /^[a-zA-Z0-9_-]{5,128}$/;
const SCALE = BigInt(10000);
const counted = new Set(["PIECE", "BOX", "ROLL", "SET"]);

function onlyKeys(value: Record<string, unknown>, permitted: string[]): boolean {
  return Object.keys(value).every(key => permitted.includes(key));
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseGoodsReceiptDraft(value: unknown): ParseResult {
  if (!record(value) || !onlyKeys(value, ["receiptNumber", "supplierId", "destinationLocationId", "description", "lines", "purchaseOrderRequestId"])) {
    return { ok: false, error: "ساختار درخواست رسید انبار معتبر نیست." };
  }
  if (value.purchaseOrderRequestId !== undefined && !isPurchaseOrderId(value.purchaseOrderRequestId)) return { ok: false, error: "شناسه سفارش خرید نامعتبر است." };
  const receiptNumber = typeof value.receiptNumber === "string" ? value.receiptNumber.trim().toUpperCase() : "";
  const supplierId = typeof value.supplierId === "string" ? value.supplierId.trim() : "";
  const destinationLocationId = typeof value.destinationLocationId === "string" ? value.destinationLocationId.trim() : "";
  const description = typeof value.description === "string" ? value.description.trim() : "";
  if (!identifier.test(receiptNumber) || !identity.test(supplierId) || !identity.test(destinationLocationId) ||
      description.length > 500 || (value.description !== undefined && typeof value.description !== "string")) {
    return { ok: false, error: "شناسه سند، تأمین‌کننده، محل انبار یا توضیحات معتبر نیست." };
  }
  if (!Array.isArray(value.lines) || value.lines.length === 0 || value.lines.length > 30) {
    return { ok: false, error: "رسید باید بین ۱ تا ۳۰ ردیف داشته باشد." };
  }
  const lines: ReceiptLineInput[] = [];
  const seen = new Set<string>();
  for (const raw of value.lines) {
    if (!record(raw) || !onlyKeys(raw, ["itemId", "batchNumber", "quantity", "unitCost"])) {
      return { ok: false, error: "ساختار یکی از ردیف‌های رسید نامعتبر است." };
    }
    const itemId = typeof raw.itemId === "string" ? raw.itemId.trim() : "";
    const batchNumber = typeof raw.batchNumber === "string" ? raw.batchNumber.trim().toUpperCase() : "";
    if (!identity.test(itemId) || !batchIdentifier.test(batchNumber) || typeof raw.quantity !== "string") {
      return { ok: false, error: "کالا، شماره بچ یا مقدار ردیف نامعتبر است." };
    }
    let quantity: bigint;
    try { quantity = parseStockDecimal(raw.quantity); }
    catch { return { ok: false, error: "مقدار باید عدد مثبت با حداکثر ۴ رقم اعشار باشد." }; }
    if (quantity <= BigInt(0)) return { ok: false, error: "مقدار کالا باید بزرگ‌تر از صفر باشد." };
    const key = `${itemId}:${batchNumber}`;
    if (seen.has(key)) return { ok: false, error: "ردیف تکراری برای یک کالا و بچ مجاز نیست." };
    seen.add(key);
    let unitCost: string | undefined;
    if (raw.unitCost !== undefined && raw.unitCost !== "") {
      if (typeof raw.unitCost !== "string") return { ok: false, error: "بهای واحد نامعتبر است." };
      try { unitCost = formatStockDecimal(parseStockDecimal(raw.unitCost)); }
      catch { return { ok: false, error: "بهای واحد با دقت مجاز تطابق ندارد." }; }
    }
    lines.push({ itemId, batchNumber, quantity: formatStockDecimal(quantity), ...(unitCost !== undefined ? { unitCost } : {}) });
  }
  return { ok: true, value: { receiptNumber, supplierId, destinationLocationId, description, lines, ...(isPurchaseOrderId(value.purchaseOrderRequestId) ? { purchaseOrderRequestId: value.purchaseOrderRequestId } : {}) } };
}

export function assertReceiptQuantityUnit(quantity: string, unit: string): void {
  const value = parseStockDecimal(quantity);
  if (value === BigInt(0)) throw new Error("مقدار کالا باید مثبت باشد.");
  if (counted.has(unit) && value % SCALE !== BigInt(0)) {
    throw new Error("واحد شمارشی اجازه مقدار اعشاری ندارد.");
  }
}

/** Immutable link between a draft movement and its receipt line; never use display text as a user field. */
export function draftReceiptMovementKey(lineId: string): string {
  if (!identity.test(lineId)) throw new Error("شناسه ردیف معتبر نیست.");
  return `RECEIPT_LINE:${lineId}`;
}

export function validateReceiptPostingLinks(lines: Array<{id:string; itemId:string; batchId:string|null; quantity:string}>,
  movements: Array<{description:string|null; itemId:string; batchId:string|null; quantity:string; movementType:string; status:string; sourceLocationId:string|null; destinationLocationId:string|null}>): void {
  if (lines.length === 0 || movements.length !== lines.length) throw new Error("تعداد ردیف‌ها و گردش‌های رسید مطابقت ندارد.");
  const byLine = new Map<string, (typeof movements)[number]>();
  for (const movement of movements) {
    if (!movement.description || byLine.has(movement.description)) throw new Error("گردش رسید تکراری یا بدون مرجع است.");
    byLine.set(movement.description, movement);
  }
  for (const line of lines) {
    const movement = byLine.get(draftReceiptMovementKey(line.id));
    if (!movement || movement.itemId !== line.itemId || movement.batchId !== line.batchId ||
        movement.quantity !== line.quantity || movement.movementType !== "RECEIPT" ||
        movement.status !== "DRAFT" || movement.sourceLocationId !== null || !movement.destinationLocationId || !line.batchId) {
      throw new Error("اطلاعات گردش و ردیف رسید با یکدیگر ناسازگار است.");
    }
  }
}
