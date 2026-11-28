/** Pure policy for one whole incoming batch. No partial acceptance or synthetic measurements. */
import { parseStockDecimal } from "./stock-availability-policy.ts";

export type QualityDecisionInput = { decision: "APPROVED" | "REJECTED"; note: string };
export type ParseResult = { ok: true; value: QualityDecisionInput } | { ok: false; error: string };

export function parseQualityDecision(value: unknown): ParseResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "درخواست کنترل کیفیت معتبر نیست." };
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => key !== "decision" && key !== "note")) {
    return { ok: false, error: "فیلد ناشناخته در درخواست کنترل کیفیت وجود دارد." };
  }
  if (record.decision !== "APPROVED" && record.decision !== "REJECTED") {
    return { ok: false, error: "نتیجه بازرسی باید تأیید یا رد باشد." };
  }
  if (typeof record.note !== "string") return { ok: false, error: "شرح بازرسی الزامی است." };
  const note = record.note.trim();
  if (note.length < 8 || note.length > 500) {
    return { ok: false, error: "شرح بازرسی باید بین ۸ تا ۵۰۰ نویسه باشد." };
  }
  return { ok: true, value: { decision: record.decision, note } };
}

export interface QualityBatchSnapshot {
  batchId: string;
  itemId: string;
  receiptId: string;
  receiptLineId: string;
  expectedQuantity: string;
  receiptStatus: string;
  batchStatus: string;
  receiptLineCount: number;
  activeReservationCount: number;
  movements: Array<{
    itemId: string; batchId: string | null; referenceId: string | null;
    referenceType: string | null; movementType: string; status: string;
    postedAt: boolean; quantity: string; sourceLocationId: string | null;
    destinationLocationId: string | null; description: string | null;
  }>;
  balances: Array<{
    itemId: string; batchId: string | null; locationId: string;
    status: string; quantity: string;
  }>;
}

/** Fail closed on any unexpected ledger row, movement, reservation or stock location. */
export function assertQualityBatchSnapshot(snapshot: QualityBatchSnapshot): void {
  if (snapshot.receiptStatus !== "POSTED" || snapshot.batchStatus !== "PENDING" ||
      snapshot.receiptLineCount !== 1 || snapshot.activeReservationCount !== 0) {
    throw new Error("بچ برای تصمیم اولیه کنترل کیفیت واجد شرایط نیست.");
  }
  if (snapshot.movements.length !== 1 || snapshot.balances.length !== 1) {
    throw new Error("گردش یا موجودی بچ با رسید ورودی تطابق ندارد.");
  }
  const movement = snapshot.movements[0];
  const balance = snapshot.balances[0];
  let receiptQuantity: bigint;
  let movementQuantity: bigint;
  let balanceQuantity: bigint;
  try {
    receiptQuantity = parseStockDecimal(snapshot.expectedQuantity);
    movementQuantity = parseStockDecimal(movement.quantity);
    balanceQuantity = parseStockDecimal(balance.quantity);
  } catch { throw new Error("مقدار رسید یا موجودی بچ معتبر نیست."); }
  if (receiptQuantity <= BigInt(0) || receiptQuantity !== movementQuantity || receiptQuantity !== balanceQuantity ||
      movement.itemId !== snapshot.itemId || movement.batchId !== snapshot.batchId ||
      movement.referenceId !== snapshot.receiptId || movement.referenceType !== "GOODS_RECEIPT" ||
      movement.description !== `RECEIPT_LINE:${snapshot.receiptLineId}` ||
      movement.movementType !== "RECEIPT" || movement.status !== "POSTED" ||
      !movement.postedAt || movement.sourceLocationId !== null || !movement.destinationLocationId ||
      balance.itemId !== snapshot.itemId || balance.batchId !== snapshot.batchId ||
      balance.locationId !== movement.destinationLocationId || balance.status !== "QUARANTINE") {
    throw new Error("تطبیق سند، بچ و مانده قرنطینه ناموفق بود؛ آزادسازی ممنوع است.");
  }
}
