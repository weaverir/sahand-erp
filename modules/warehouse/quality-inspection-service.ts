import "server-only";
import { prisma } from "@/libs/prisma";
import { assertQualityBatchSnapshot, type QualityDecisionInput } from "./quality-inspection-policy";

export class QualityInspectionError extends Error {
  constructor(message: string, public readonly statusCode = 409) {
    super(message); this.name = "QualityInspectionError";
  }
}
const txOptions = { isolationLevel: "Serializable" as const, timeout: 15000 };
const prismaCode = (error: unknown, code: string) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

/** Only the latest 40 posted receipts. Status describes batch QC, not metrological verification. */
export async function listQualityInspectionBatches() {
  const receipts = await prisma.goodsReceipt.findMany({
    where: { status: "POSTED" }, orderBy: [{ receiptDate: "desc" }, { id: "desc" }], take: 40,
    select: {
      id: true, receiptNumber: true, receiptDate: true,
      supplier: { select: { code: true, name: true } },
      lines: {
        orderBy: { lineNumber: "asc" },
        select: {
          id: true, quantity: true,
          item: { select: { id: true, sku: true, name: true, baseUnit: true } },
          batch: {
            select: { id: true, batchNumber: true, qualityStatus: true, updatedAt: true,
              balances: { select: { quantity: true, status: true,
                location: { select: { code: true, name: true, warehouse: { select: { name: true } } } },
              } },
            },
          },
        },
      },
    },
  });
  return { batches: receipts.flatMap(receipt => receipt.lines
    .filter(line => line.batch !== null)
    .map(line => ({
      batchId: line.batch!.id, batchNumber: line.batch!.batchNumber,
      qualityStatus: line.batch!.qualityStatus, updatedAt: line.batch!.updatedAt.toISOString(),
      receiptNumber: receipt.receiptNumber, receiptDate: receipt.receiptDate.toISOString(),
      supplierName: receipt.supplier.name, supplierCode: receipt.supplier.code,
      itemSku: line.item.sku, itemName: line.item.name, unit: line.item.baseUnit,
      quantity: line.quantity.toString(),
      balances: line.batch!.balances.map(b => ({ quantity: b.quantity.toString(), status: b.status,
        locationName: `${b.location.warehouse.name} / ${b.location.name} (${b.location.code})`,
      })),
    }))) };
}

/**
 * Whole-batch quality disposition. Reclassification changes StockBalance.status, not physical quantity.
 * It does NOT verify declared meter/weight quantities; these remain uncertain to MRP.
 */
export async function decideIncomingBatchQuality(batchId: string, input: QualityDecisionInput, actorUserId: string) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        const line = await tx.goodsReceiptLine.findFirst({
          where: { batchId, receipt: { status: "POSTED" } },
          select: {
            id: true, receiptId: true, itemId: true, batchId: true, quantity: true,
            receipt: { select: { status: true, receiptNumber: true } },
            item: { select: { isActive: true, baseUnit: true, sku: true } },
            batch: { select: { itemId: true, qualityStatus: true, batchNumber: true } },
          },
        });
        if (!line?.batch) throw new QualityInspectionError("بچ مربوط به رسید نهایی پیدا نشد.", 404);
        if (!line.item.isActive || line.batch.itemId !== line.itemId) {
          throw new QualityInspectionError("هویت کالا و بچ یا وضعیت کالا معتبر نیست.");
        }
        const [lineCount, movements, balances, reservations] = await Promise.all([
          tx.goodsReceiptLine.count({ where: { batchId } }),
          tx.stockMovement.findMany({ where: { batchId }, select: {
            itemId: true, batchId: true, referenceId: true, referenceType: true,
            movementType: true, status: true, postedAt: true, quantity: true,
            sourceLocationId: true, destinationLocationId: true, description: true,
          } }),
          tx.stockBalance.findMany({ where: { batchId }, select: {
            id: true, itemId: true, batchId: true, locationId: true, status: true, quantity: true,
          } }),
          tx.stockReservation.count({ where: { batchId, isActive: true } }),
        ]);
        try {
          assertQualityBatchSnapshot({
            batchId, itemId: line.itemId, receiptId: line.receiptId, receiptLineId: line.id,
            expectedQuantity: line.quantity.toString(), receiptStatus: line.receipt.status,
            batchStatus: line.batch.qualityStatus, receiptLineCount: lineCount,
            activeReservationCount: reservations,
            movements: movements.map(row => ({ ...row, quantity: row.quantity.toString(), postedAt: row.postedAt !== null })),
            balances: balances.map(row => ({ ...row, quantity: row.quantity.toString() })),
          });
        } catch (error) {
          throw new QualityInspectionError(error instanceof Error ? error.message : "امکان بررسی کیفیت وجود ندارد.");
        }
        const balance = balances[0];
        const location = await tx.stockLocation.findFirst({
          where: { id: balance.locationId, isActive: true, warehouse: { isActive: true } },
          select: { id: true },
        });
        if (!location) throw new QualityInspectionError("محل انبار غیرفعال است؛ آزادسازی ممنوع است.");
        const targetStockStatus = input.decision === "APPROVED" ? "AVAILABLE" : "BLOCKED";
        const updatedBalance = await tx.stockBalance.updateMany({
          where: { id: balance.id, status: "QUARANTINE", quantity: balance.quantity },
          data: { status: targetStockStatus },
        });
        if (updatedBalance.count !== 1) throw new QualityInspectionError("مانده بچ هم‌زمان تغییر کرده است.");
        const updatedBatch = await tx.batch.updateMany({
          where: { id: batchId, qualityStatus: "PENDING" },
          data: { qualityStatus: input.decision },
        });
        if (updatedBatch.count !== 1) throw new QualityInspectionError("برای این بچ قبلاً تصمیم کیفیت ثبت شده است.");
        await tx.auditLog.create({ data: {
          actorUserId, action: "WAREHOUSE_QUALITY_DECIDED", entityType: "Batch", entityId: batchId,
          details: {
            decision: input.decision, note: input.note, receiptId: line.receiptId,
            receiptNumber: line.receipt.receiptNumber, batchNumber: line.batch.batchNumber,
            itemId: line.itemId, itemSku: line.item.sku, quantity: line.quantity.toString(),
            baseUnit: line.item.baseUnit, locationId: balance.locationId,
            stockStatusFrom: "QUARANTINE", stockStatusTo: targetStockStatus,
            measurementVerified: false,
          },
        } });
        return { batchId, decision: input.decision, stockStatus: targetStockStatus,
          quantity: line.quantity.toString(), measurementVerified: false };
      }, txOptions);
    } catch (error) {
      if (prismaCode(error, "P2034")) {
        if (retry < 2) continue;
        throw new QualityInspectionError("تداخل هم‌زمان در تصمیم کیفیت؛ عملیات ثبت نشد.");
      }
      if (prismaCode(error, "P2002")) throw new QualityInspectionError("وضعیت مقصد موجودی از قبل وجود دارد؛ تصمیم ثبت نشد.");
      throw error;
    }
  }
  throw new QualityInspectionError("تصمیم کیفیت ثبت نشد.");
}
