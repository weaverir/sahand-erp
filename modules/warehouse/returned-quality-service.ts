import "server-only";
import { prisma } from "@/libs/prisma";
import type { QualityDecisionInput } from "./quality-inspection-policy";
import { assertReturnedQualitySnapshot } from "./returned-quality-policy";

export class ReturnedQualityError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "ReturnedQualityError"; }
}
const TX = { isolationLevel: "Serializable" as const, timeout: 15000 };
const isCode = (error: unknown, code: string) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

/** List only actual production-return batches, never inbound supplier receipt batches. */
export async function listReturnedQualityBatches() {
  const returns = await prisma.productionMaterialReturn.findMany({
    where: { status: "RECEIVED" },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: 80,
    select: {
      id: true, receivedAt: true, receivedByUserId: true, requestedByUserId: true,
      kit: { select: { sequence: true, workOrder: { select: { orderNumber: true } } } },
      destinationLocation: { select: { name: true, warehouse: { select: { name: true } } } },
      lines: { select: {
        id: true, quantity: true, receivedBatchId: true,
        kitLine: { select: { item: { select: { id: true, sku: true, name: true, baseUnit: true } } } },
        receivedBatch: { select: { id: true, batchNumber: true, qualityStatus: true, updatedAt: true,
          balances: { select: { quantity: true, status: true } },
        } },
      } },
    },
  });
  return { batches: returns.flatMap(row => row.lines.flatMap(line => {
    const batch = line.receivedBatch;
    if (!batch || !line.receivedBatchId) return [];
    return [{
      batchId: batch.id, batchNumber: batch.batchNumber, qualityStatus: batch.qualityStatus,
      updatedAt: batch.updatedAt.toISOString(), returnId: row.id,
      orderNumber: row.kit.workOrder.orderNumber, kitSequence: row.kit.sequence,
      receivedAt: row.receivedAt?.toISOString() ?? null,
      itemSku: line.kitLine.item.sku, itemName: line.kitLine.item.name,
      unit: line.kitLine.item.baseUnit, quantity: line.quantity.toString(),
      locationName: `${row.destinationLocation.warehouse.name} / ${row.destinationLocation.name}`,
      balances: batch.balances.map(b => ({ status: b.status, quantity: b.quantity.toString() })),
    }];
  })) };
}

/** QC operates on the *new* return batch only; never alters previous issue or return documents.
 * Re-classification, batch state and audit are committed in one serializable transaction.
 */
export async function decideReturnedBatchQuality(batchId: string, decision: QualityDecisionInput, actorUserId: string) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        const line = await tx.productionMaterialReturnLine.findUnique({
          where: { receivedBatchId: batchId },
          select: {
            id: true, returnId: true, kitLineId: true, sourceBatchId: true, receivedBatchId: true, quantity: true,
            kitLine: { select: { itemId: true, batchId: true, item: { select: { isActive: true, baseUnit: true, sku: true } } } },
            receivedBatch: { select: { id: true, itemId: true, batchNumber: true, qualityStatus: true } },
            returnRecord: { select: {
              id: true, status: true, kitId: true, receivedAt: true, receivedByUserId: true,
              requestedByUserId: true, destinationLocationId: true,
            } },
          },
        });
        if (!line?.receivedBatch || line.receivedBatch.id !== batchId) throw new ReturnedQualityError("بچ برگشتی دریافت‌شده پیدا نشد.", 404);
        if (line.returnRecord.requestedByUserId === actorUserId || line.returnRecord.receivedByUserId === actorUserId) {
          throw new ReturnedQualityError("بازرس کیفیت باید مستقل از درخواست‌کننده و دریافت‌کننده برگشت باشد.", 403);
        }
        const [lineCount, receiptCount, reservations, measurements, movements, balances] = await Promise.all([
          tx.productionMaterialReturnLine.count({ where: { receivedBatchId: batchId } }),
          tx.goodsReceiptLine.count({ where: { batchId } }),
          tx.stockReservation.count({ where: { batchId, isActive: true } }),
          tx.stockMeasurement.count({ where: { batchId } }),
          tx.stockMovement.findMany({ where: { batchId }, select: {
            itemId: true, batchId: true, referenceId: true, referenceType: true,
            movementType: true, status: true, postedAt: true, quantity: true,
            sourceLocationId: true, destinationLocationId: true, description: true,
          } }),
          tx.stockBalance.findMany({ where: { batchId }, select: {
            id: true, itemId: true, batchId: true, locationId: true, status: true, quantity: true,
          } }),
        ]);
        try {
          assertReturnedQualitySnapshot({
            batchId, batchItemId: line.receivedBatch.itemId, batchStatus: line.receivedBatch.qualityStatus,
            lineCount, goodsReceiptLineCount: receiptCount, activeReservationCount: reservations, measurementCount: measurements,
            itemId: line.kitLine.itemId, itemActive: line.kitLine.item.isActive,
            returnId: line.returnRecord.id, returnStatus: line.returnRecord.status,
            returnReceived: line.returnRecord.receivedAt !== null && line.returnRecord.receivedByUserId !== null, destinationLocationId: line.returnRecord.destinationLocationId,
            kitId: line.returnRecord.kitId, kitLineId: line.kitLineId, sourceBatchId: line.sourceBatchId,
            kitLineBatchId: line.kitLine.batchId, expectedQuantity: line.quantity.toString(),
            movements: movements.map(m => ({ ...m, posted: m.postedAt !== null, quantity: m.quantity.toString() })),
            balances: balances.map(b => ({ ...b, quantity: b.quantity.toString() })),
          });
        } catch (error) {
          throw new ReturnedQualityError(error instanceof Error ? error.message : "تطبیق سند برگشتی ناموفق بود.");
        }
        const balance = balances[0];
        const location = await tx.stockLocation.findFirst({
          where: { id: balance.locationId, isActive: true, warehouse: { isActive: true } }, select: { id: true },
        });
        if (!location) throw new ReturnedQualityError("محل انبار برگشتی غیرفعال است.");
        const targetStatus = decision.decision === "APPROVED" ? "AVAILABLE" : "BLOCKED";
        const stockUpdated = await tx.stockBalance.updateMany({
          where: { id: balance.id, status: "QUARANTINE", quantity: balance.quantity },
          data: { status: targetStatus },
        });
        if (stockUpdated.count !== 1) throw new ReturnedQualityError("موجودی قرنطینه هم‌زمان تغییر کرده است.");
        const batchUpdated = await tx.batch.updateMany({
          where: { id: batchId, qualityStatus: "PENDING" },
          data: { qualityStatus: decision.decision },
        });
        if (batchUpdated.count !== 1) throw new ReturnedQualityError("برای این بچ قبلاً تصمیم کیفیت ثبت شده است.");
        await tx.auditLog.create({ data: {
          actorUserId, action: "WAREHOUSE_RETURN_QUALITY_DECIDED", entityType: "Batch", entityId: batchId,
          details: {
            decision: decision.decision, note: decision.note, returnId: line.returnId, returnLineId: line.id,
            batchNumber: line.receivedBatch.batchNumber, itemId: line.kitLine.itemId,
            itemSku: line.kitLine.item.sku, quantity: line.quantity.toString(), baseUnit: line.kitLine.item.baseUnit,
            locationId: balance.locationId, stockStatusFrom: "QUARANTINE", stockStatusTo: targetStatus,
            measurementVerified: false,
          },
        } });
        return { batchId, decision: decision.decision, stockStatus: targetStatus,
          quantity: line.quantity.toString(), measurementVerified: false };
      }, TX);
    } catch (error) {
      if (isCode(error, "P2034")) {
        if (retry < 2) continue;
        throw new ReturnedQualityError("تداخل هم‌زمان در کنترل کیفیت برگشتی؛ عملیات ثبت نشد.");
      }
      if (isCode(error, "P2002")) throw new ReturnedQualityError("وضعیت موجودی مقصد قبلاً ثبت شده و تصمیم ذخیره نشد.");
      throw error;
    }
  }
  throw new ReturnedQualityError("تصمیم کنترل کیفیت برگشتی ثبت نشد.");
}
