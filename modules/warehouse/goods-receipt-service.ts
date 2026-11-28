import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { assertNewPurchaseReceipt, assertLinkedPosting, PurchaseReceiptError, parseCancelReceipt } from "./purchase-receipt-policy";
import { requirePurchaseReceiptGrants, loadPurchaseReceiptEvidence, purchaseReceiptGrant } from "./purchase-receipt-service";
import { type ReceiptDraftInput, assertReceiptQuantityUnit, draftReceiptMovementKey, validateReceiptPostingLinks } from "./goods-receipt-policy";

export class GoodsReceiptError extends Error {
  constructor(message: string, public readonly statusCode = 422) { super(message); this.name = "GoodsReceiptError"; }
}
const txOptions = { isolationLevel: "Serializable" as const, timeout: 15000 };
const isErrorCode = (error: unknown, code: string) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;

/** Create a draft and draft movement lines; neither StockBalance nor posted ledger is changed. */
export async function createSupplierReceiptDraft(input: ReceiptDraftInput, actorUserId: string) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        if (input.purchaseOrderRequestId) {
          await requirePurchaseReceiptGrants(tx, actorUserId, "create");
          const { order, receipts } = await loadPurchaseReceiptEvidence(tx, input.purchaseOrderRequestId);
          assertNewPurchaseReceipt(order, receipts, input.supplierId, input.lines);
        }
        const [supplier, location, items] = await Promise.all([
          tx.supplier.findFirst({ where: { id: input.supplierId, isActive: true }, select: { id: true } }),
          tx.stockLocation.findFirst({ where: { id: input.destinationLocationId, isActive: true, warehouse: { isActive: true } }, select: { id: true } }),
          tx.item.findMany({ where: { id: { in: input.lines.map(line => line.itemId) }, isActive: true }, select: { id: true, baseUnit: true } }),
        ]);
        if (!supplier) throw new GoodsReceiptError("تأمین‌کننده فعال یافت نشد.");
        if (!location) throw new GoodsReceiptError("محل انبار فعال یافت نشد.");
        const itemUnits = new Map(items.map(item => [item.id, item.baseUnit]));
        for (const line of input.lines) {
          const unit = itemUnits.get(line.itemId);
          if (!unit) throw new GoodsReceiptError("کالا وجود ندارد یا غیرفعال است.");
          try { assertReceiptQuantityUnit(line.quantity, unit); }
          catch (error) { throw new GoodsReceiptError(error instanceof Error ? error.message : "مقدار کالا معتبر نیست."); }
        }
        const receipt = await tx.goodsReceipt.create({
          data: { receiptNumber: input.receiptNumber, supplierId: input.supplierId, status: "DRAFT", description: input.description || null, ...(input.purchaseOrderRequestId ? { purchaseOrderRequestId: input.purchaseOrderRequestId, purchaseReceiptCreatedByUserId: actorUserId } : {}) },
          select: { id: true, receiptNumber: true, status: true },
        });
        for (let i = 0; i < input.lines.length; i++) {
          const line = input.lines[i];
          // Never merge an incoming supplier delivery into an existing batch whose provenance could differ.
          // Each receipt line creates a distinct internal batch identity, preventing accidental traceability loss.
          const batch = await tx.batch.create({
            data: { itemId: line.itemId, batchNumber: line.batchNumber, qualityStatus: "PENDING" },
            select: { id: true },
          });
          const receiptLine = await tx.goodsReceiptLine.create({
            data: { receiptId: receipt.id, lineNumber: i + 1, itemId: line.itemId, batchId: batch.id, quantity: line.quantity, unitCost: line.unitCost ?? null },
            select: { id: true },
          });
          await tx.stockMovement.create({
            data: {
              itemId: line.itemId, batchId: batch.id,
              destinationLocationId: input.destinationLocationId,
              sourceLocationId: null,
              movementType: "RECEIPT", quantity: line.quantity, unitCost: line.unitCost ?? null,
              referenceType: "GOODS_RECEIPT", referenceId: receipt.id,
              description: draftReceiptMovementKey(receiptLine.id), status: "DRAFT",
            },
          });
        }
        await tx.auditLog.create({ data: { actorUserId, action: "GOODS_RECEIPT_DRAFT_CREATED", entityType: "GoodsReceipt", entityId: receipt.id, details: { receiptNumber: receipt.receiptNumber, lineCount: input.lines.length, destinationLocationId: input.destinationLocationId, ...(input.purchaseOrderRequestId ? { purchaseOrderRequestId: input.purchaseOrderRequestId } : {}) } } });
        return receipt;
      }, txOptions);
    } catch (error) {
      if (isErrorCode(error,"P2002")) throw new GoodsReceiptError("شماره رسید یا شناسه بچ از قبل ثبت شده است؛ برای محموله جدید شناسه مستقل انتخاب کنید.", 409);
      if (isErrorCode(error,"P2034")) {
        if (retry < 2) continue;
        throw new GoodsReceiptError("تداخل هم‌زمان در ثبت رسید؛ دوباره تلاش کنید.", 409);
      }
      throw error;
    }
  }
  throw new GoodsReceiptError("ثبت رسید ناموفق بود.", 409);
}

/** Approval is an atomic document/ledger/balance posting; repeating the POST cannot add stock twice. */
export async function postSupplierReceipt(id: string, actorUserId: string) {
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        const receipt = await tx.goodsReceipt.findUnique({
          where: { id },
          select: {
            id: true, status: true, receiptNumber: true, purchaseOrderRequestId: true,
            supplier: { select: { isActive: true } },
            lines: {
              orderBy: { lineNumber: "asc" },
              select: { id: true, itemId: true, batchId: true, quantity: true, unitCost: true,
                item: { select: { isActive: true, baseUnit: true } },
                batch: { select: { itemId: true, qualityStatus: true } },
              },
            },
          },
        });
        if (!receipt) throw new GoodsReceiptError("رسید پیدا نشد.", 404);
        if (receipt.status !== "DRAFT") throw new GoodsReceiptError("فقط رسید پیش‌نویس قابل تأیید است.", 409);
        if (receipt.purchaseOrderRequestId) {
          await requirePurchaseReceiptGrants(tx, actorUserId, "approve");
          const { order, receipts } = await loadPurchaseReceiptEvidence(tx, receipt.purchaseOrderRequestId);
          assertLinkedPosting(order, receipts, id, actorUserId);
        }
        if (!receipt.supplier.isActive) throw new GoodsReceiptError("تأمین‌کننده غیرفعال شده است.");
        const movements = await tx.stockMovement.findMany({
          where: { referenceType: "GOODS_RECEIPT", referenceId: id },
          select: {
            id: true, itemId: true, batchId: true, quantity: true, movementType: true,
            status: true, sourceLocationId: true, destinationLocationId: true, description: true,
            unitCost: true, postedAt: true,
          },
        });
        try {
          validateReceiptPostingLinks(
            receipt.lines.map(line => ({ id: line.id, itemId: line.itemId, batchId: line.batchId, quantity: line.quantity.toString() })),
            movements.map(movement => ({...movement, quantity: movement.quantity.toString() })),
          );
        } catch { throw new GoodsReceiptError("تطبیق ردیف‌های رسید با گردش انبار ناموفق بود؛ تأیید مسدود شد.", 409); }
        const byKey = new Map(movements.map(m => [m.description, m]));
        for (const line of receipt.lines) {
          if (!line.item.isActive || !line.batch || line.batch.itemId !== line.itemId || line.batch.qualityStatus === "REJECTED") {
            throw new GoodsReceiptError("کالا یا بچ معتبر نیست؛ تأیید رسید مسدود شد.");
          }
          try { assertReceiptQuantityUnit(line.quantity.toString(), line.item.baseUnit); }
          catch { throw new GoodsReceiptError("واحد یا تعداد کالا معتبر نیست."); }
          const movement = byKey.get(draftReceiptMovementKey(line.id));
          if (!movement?.destinationLocationId || movement.unitCost?.toString() !== line.unitCost?.toString()) {
            throw new GoodsReceiptError("بهای واحد یا مقصد ردیف مغایرت دارد.", 409);
          }
          const dest = await tx.stockLocation.findFirst({
            where: { id: movement.destinationLocationId, isActive: true, warehouse: { isActive: true } },
            select: { id: true },
          });
          if (!dest) throw new GoodsReceiptError("محل انبار غیرفعال یا حذف شده است.");
        }
        if (receipt.purchaseOrderRequestId) {
          await assertUnusedLinkedBatches(tx, receipt.lines, movements);
        }
        const marked = await tx.goodsReceipt.updateMany({ where: { id, status: "DRAFT" }, data: { status: "POSTED" } });
        if (marked.count !== 1) throw new GoodsReceiptError("رسید قبلاً تأیید شده یا وضعیت آن تغییر کرده است.", 409);
        const postedAt = new Date();
        for (const movement of movements) {
          if (!movement.batchId || !movement.destinationLocationId) throw new GoodsReceiptError("شناسه بچ و مقصد الزامی است.");
          const updated = await tx.stockMovement.updateMany({ where: { id: movement.id, status: "DRAFT" }, data: { status: "POSTED", postedAt } });
          if (updated.count !== 1) throw new GoodsReceiptError("گردش قبلاً ثبت نهایی شده است.", 409);
          // Every incoming batch is quarantined until a separate QC decision and authorized stock release.
          await tx.stockBalance.upsert({
            where: { itemId_locationId_batchId_status: { itemId: movement.itemId, locationId: movement.destinationLocationId, batchId: movement.batchId, status: "QUARANTINE" } },
            update: { quantity: { increment: movement.quantity } },
            create: { itemId: movement.itemId, locationId: movement.destinationLocationId, batchId: movement.batchId, status: "QUARANTINE", quantity: movement.quantity },
          });
        }
        await tx.auditLog.create({ data: { actorUserId, action: "GOODS_RECEIPT_POSTED", entityType: "GoodsReceipt", entityId: id, details: { receiptNumber: receipt.receiptNumber, movementIds: movements.map(m => m.id), status: "QUARANTINE", ...(receipt.purchaseOrderRequestId ? { purchaseOrderRequestId: receipt.purchaseOrderRequestId } : {}) } } });
        return { id, receiptNumber: receipt.receiptNumber, status: "POSTED" as const, stockStatus: "QUARANTINE" as const };
      }, txOptions);
    } catch (error) {
      if (isErrorCode(error,"P2034")) {
        if (retry < 2) continue;
        throw new GoodsReceiptError("تداخل هم‌زمان در تأیید رسید؛ دوباره تلاش کنید.", 409);
      }
      if (isErrorCode(error,"P2002")) throw new GoodsReceiptError("تداخل کلید موجودی؛ عملیات به‌صورت کامل برگشت خورد.",409);
      throw error;
    }
  }
  throw new GoodsReceiptError("تأیید رسید ناموفق بود.", 409);
}

/** Linked draft batches must be fresh: no posted movement, balance, or competing receipt line. */
async function assertUnusedLinkedBatches(tx: Prisma.TransactionClient, lines: { batchId: string | null; batch: { qualityStatus: string } | null }[], movements: { postedAt: Date | null }[]) {
  const ids = lines.flatMap(line => line.batchId ? [line.batchId] : []);
  if (ids.length !== lines.length || !ids.length || new Set(ids).size !== ids.length || lines.some(line => line.batch?.qualityStatus !== "PENDING") || movements.some(m => m.postedAt !== null)) throw new PurchaseReceiptError("بچ‌های رسید سفارش باید مستقل و در انتظار کنترل کیفیت باشند.");
  const [balance, reservation, movementCount, lineCount] = await Promise.all([
    tx.stockBalance.count({ where: { batchId: { in: ids } } }),
    tx.stockReservation.count({ where: { batchId: { in: ids } } }),
    tx.stockMovement.count({ where: { batchId: { in: ids } } }),
    tx.goodsReceiptLine.count({ where: { batchId: { in: ids } } }),
  ]);
  if (balance || reservation || movementCount !== lines.length || lineCount !== lines.length) throw new PurchaseReceiptError("بچ رسید سفارش دارای سابقه یا موجودی متعارض است.");
}

/** Cancel only a linked draft; retain document, batches and cancelled movements for audit. */
export async function cancelLinkedReceipt(id: string, actorUserId: string, raw: unknown) {
  const note = parseCancelReceipt(raw);
  for (let retry = 0; retry < 3; retry++) {
    try {
      return await prisma.$transaction(async tx => {
        await requirePurchaseReceiptGrants(tx, actorUserId);
        const [create, approve] = await Promise.all([purchaseReceiptGrant(actorUserId, "warehouse.goods_receipt.create", tx), purchaseReceiptGrant(actorUserId, "warehouse.goods_receipt.approve", tx)]);
        if (!create && !approve) throw new PurchaseReceiptError("مجوز لغو پیش‌نویس لازم است.", 403);
        const receipt = await tx.goodsReceipt.findUnique({ where: { id }, select: { id: true, receiptNumber: true, status: true, purchaseOrderRequestId: true, purchaseReceiptCreatedByUserId: true, lines: { take: 31, select: { id: true, itemId: true, batchId: true, quantity: true, batch: { select: { qualityStatus: true, itemId: true } } } } } });
        if (!receipt) throw new GoodsReceiptError("رسید پیدا نشد.", 404);
        if (!receipt.purchaseOrderRequestId || !receipt.purchaseReceiptCreatedByUserId || receipt.status !== "DRAFT") throw new PurchaseReceiptError("فقط پیش‌نویس متصل به سفارش قابل لغو است.");
        if (!approve && (!create || receipt.purchaseReceiptCreatedByUserId !== actorUserId)) throw new PurchaseReceiptError("لغو فقط توسط ثبت‌کننده دارای مجوز یا تأییدکننده مجاز است.", 403);
        if (receipt.lines.length > 30 || receipt.lines.some(line => line.batch?.itemId !== line.itemId)) throw new PurchaseReceiptError("ردیف‌های رسید نامعتبرند.");
        const movements = await tx.stockMovement.findMany({ where: { referenceType: "GOODS_RECEIPT", referenceId: id }, take: 31, select: { id: true, itemId: true, batchId: true, quantity: true, status: true, movementType: true, sourceLocationId: true, destinationLocationId: true, description: true, postedAt: true } });
        try { validateReceiptPostingLinks(receipt.lines.map(line => ({ ...line, quantity: line.quantity.toString() })), movements.map(m => ({ ...m, quantity: m.quantity.toString() }))); }
        catch { throw new PurchaseReceiptError("گردش پیش‌نویس با رسید تطابق ندارد."); }
        await assertUnusedLinkedBatches(tx, receipt.lines, movements);
        const marked = await tx.goodsReceipt.updateMany({ where: { id, status: "DRAFT" }, data: { status: "CANCELLED" } });
        if (marked.count !== 1) throw new PurchaseReceiptError("وضعیت رسید تغییر کرده است.");
        const cancelled = await tx.stockMovement.updateMany({ where: { id: { in: movements.map(m => m.id) }, status: "DRAFT" }, data: { status: "CANCELLED" } });
        if (cancelled.count !== movements.length) throw new PurchaseReceiptError("وضعیت گردش‌ها تغییر کرده است.");
        await tx.auditLog.create({ data: { actorUserId, action: "PURCHASE_RECEIPT_DRAFT_CANCELLED", entityType: "GoodsReceipt", entityId: id, details: { receiptNumber: receipt.receiptNumber, purchaseOrderRequestId: receipt.purchaseOrderRequestId, note, movementIds: movements.map(m => m.id) } } });
        return { id, receiptNumber: receipt.receiptNumber, status: "CANCELLED" as const };
      }, txOptions);
    } catch (error) {
      if (isErrorCode(error, "P2034") && retry < 2) continue;
      if (isErrorCode(error, "P2034")) throw new PurchaseReceiptError("تداخل هم‌زمان در لغو رسید.");
      throw error;
    }
  }
  throw new PurchaseReceiptError("لغو رسید ناموفق بود.");
}

export async function listSupplierReceipts() {
  const rows = await prisma.goodsReceipt.findMany({
    take: 40, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true, receiptNumber: true, status: true, receiptDate: true, description: true, purchaseOrderRequestId: true, purchaseReceiptCreatedByUserId: true,
      supplier: { select: { code: true, name: true } },
      lines: { orderBy: { lineNumber: "asc" }, select: { id: true, quantity: true,
        item: { select: { sku: true, name: true, baseUnit: true } },
        batch: { select: { batchNumber: true } },
      } },
    },
  });
  return rows.map(row => ({
    ...row, receiptDate: row.receiptDate.toISOString(),
    lines: row.lines.map(line => ({...line, quantity: line.quantity.toString()})),
  }));
}

export async function getSupplierReceiptReferences() {
  const [suppliers, locations, items] = await Promise.all([
    prisma.supplier.findMany({where:{isActive:true},orderBy:{name:"asc"},take:301,select:{id:true,code:true,name:true}}),
    prisma.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},orderBy:{code:"asc"},take:301,select:{id:true,code:true,name:true,warehouse:{select:{code:true,name:true}}}}),
    prisma.item.findMany({where:{isActive:true},orderBy:{sku:"asc"},take:501,select:{id:true,sku:true,name:true,baseUnit:true}}),
  ]);
  if (suppliers.length>300 || locations.length>300 || items.length>500) throw new GoodsReceiptError("تعداد اطلاعات مرجع زیاد است؛ جست‌وجوی صفحه‌بندی‌شده لازم است.", 409);
  return {suppliers,locations,items};
}
