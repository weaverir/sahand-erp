/** Whole-batch disposition for a physically received production return.
 * It is separate from incoming GOODS_RECEIPT quality decisions and never changes quantity.
 */
import { parseStockDecimal } from "./stock-availability-policy.ts";
import { RETURN_REFERENCE_TYPE } from "../production/material-return-policy.ts";

export interface ReturnedQualitySnapshot {
  batchId: string;
  batchItemId: string;
  batchStatus: string;
  lineCount: number;
  goodsReceiptLineCount: number;
  activeReservationCount: number;
  measurementCount: number;
  itemId: string;
  itemActive: boolean;
  returnId: string;
  returnStatus: string;
  returnReceived: boolean;
  destinationLocationId: string;
  kitId: string;
  kitLineId: string;
  sourceBatchId: string;
  kitLineBatchId: string;
  expectedQuantity: string;
  movements: Array<{
    itemId: string; batchId: string | null; referenceId: string | null;
    referenceType: string | null; movementType: string; status: string;
    posted: boolean; quantity: string; sourceLocationId: string | null;
    destinationLocationId: string | null; description: string | null;
  }>;
  balances: Array<{
    itemId: string; batchId: string | null; locationId: string;
    status: string; quantity: string;
  }>;
}

/** Refuse ambiguous provenance, stale ledger state, and already-determined batches. */
export function assertReturnedQualitySnapshot(s: ReturnedQualitySnapshot): void {
  if (s.returnStatus !== "RECEIVED" || !s.returnReceived || s.batchStatus !== "PENDING" ||
      s.batchItemId !== s.itemId || !s.itemActive ||
      s.lineCount !== 1 || s.goodsReceiptLineCount !== 0 ||
      s.activeReservationCount !== 0 || s.measurementCount !== 0 ||
      s.sourceBatchId !== s.kitLineBatchId) {
    throw new Error("اصالت بچ برگشتی یا وضعیت اولیه آن برای کنترل کیفیت معتبر نیست.");
  }
  if (s.movements.length !== 1 || s.balances.length !== 1) {
    throw new Error("گردش یا مانده بچ برگشتی یکتا نیست؛ تعیین تکلیف مسدود شد.");
  }
  const m = s.movements[0];
  const b = s.balances[0];
  let expected: bigint;
  let moved: bigint;
  let book: bigint;
  try {
    expected = parseStockDecimal(s.expectedQuantity);
    moved = parseStockDecimal(m.quantity);
    book = parseStockDecimal(b.quantity);
  } catch { throw new Error("مقدار مواد برگشتی یا مانده انبار معتبر نیست."); }
  if (expected <= BigInt(0) || expected !== moved || expected !== book ||
      m.itemId !== s.itemId || m.batchId !== s.batchId ||
      m.referenceId !== s.returnId || m.referenceType !== RETURN_REFERENCE_TYPE ||
      m.description !== `Production kit ${s.kitId}; kit line ${s.kitLineId}; original batch ${s.sourceBatchId}` ||
      m.movementType !== "RETURN" || m.status !== "POSTED" || !m.posted ||
      m.sourceLocationId !== null || m.destinationLocationId !== s.destinationLocationId ||
      b.itemId !== s.itemId || b.batchId !== s.batchId ||
      b.locationId !== s.destinationLocationId || b.status !== "QUARANTINE") {
    throw new Error("مغایرت بین برگشت تولید، گردش ثبت‌شده و قرنطینه؛ آزادسازی ممنوع است.");
  }
}
