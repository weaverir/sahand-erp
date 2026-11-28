import "server-only";

import { prisma } from "@/libs/prisma";
import { type BomDraftInput, quantityFitsUnit } from "./bom-draft-policy";
import { BomInputError } from "./bom-draft-service";

/**
 * Safe, transactionally audited changes for existing drafts. Approved BOMs
 * remain immutable. Optimistic version check prevents lost edits from 2 tabs.
 */
function assertTimestamp(value: string): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
    throw new BomInputError("زمان نسخه ویرایشی معتبر نیست.", 400);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== value) {
    throw new BomInputError("زمان نسخه ویرایشی معتبر نیست.", 400);
  }
  return date;
}

export async function updateExistingDraft(
  id: string,
  input: BomDraftInput,
  expectedUpdatedAt: string,
  actorUserId: string,
) {
  const expected = assertTimestamp(expectedUpdatedAt);
  return prisma.$transaction(async (tx) => {
    const draft = await tx.bomVersion.findUnique({
      where: { id },
      select: { id: true, status: true, productProfile: { select: { itemId: true } } },
    });
    if (!draft) throw new BomInputError("ساختار BOM وجود ندارد.", 404);
    if (draft.status !== "DRAFT") throw new BomInputError("فقط پیش‌نویس قابل ویرایش است.", 409);
    if (draft.productProfile.itemId !== input.productItemId) {
      throw new BomInputError("محصول پیش‌نویس موجود قابل تغییر نیست؛ یک BOM جدید بسازید.", 409);
    }
    if (await tx.workOrder.count({ where: { bomVersionId: id } }) > 0) {
      throw new BomInputError("این BOM در دستور تولید استفاده شده و قابل ویرایش نیست.", 409);
    }
    const [product, components] = await Promise.all([
      tx.item.findUnique({
        where: { id: input.productItemId },
        select: { isActive: true, itemType: true },
      }),
      tx.item.findMany({
        where: { id: { in: input.lines.map((line) => line.componentItemId) }, isActive: true },
        select: { id: true, baseUnit: true },
      }),
    ]);
    if (!product?.isActive || !["FINISHED_GOOD", "SEMI_FINISHED"].includes(product.itemType)) {
      throw new BomInputError("محصول فعال و قابل ساخت نیست.");
    }
    if (components.length !== input.lines.length) {
      throw new BomInputError("یک یا چند ماده اولیه وجود ندارد یا غیرفعال است.");
    }
    const units = new Map(components.map((item) => [item.id, item.baseUnit]));
    for (const line of input.lines) {
      if (!quantityFitsUnit(line.quantity, units.get(line.componentItemId) ?? "")) {
        throw new BomInputError("مقدار مصرف با واحد پایه ماده سازگار نیست.");
      }
    }
    const changed = await tx.bomVersion.updateMany({
      where: { id, status: "DRAFT", updatedAt: expected },
      data: { notes: input.notes || null },
    });
    if (changed.count !== 1) {
      throw new BomInputError("این پیش‌نویس در جای دیگری تغییر کرده است؛ صفحه را تازه‌سازی کنید.", 409);
    }
    await tx.bomLine.deleteMany({ where: { bomVersionId: id } });
    await tx.bomLine.createMany({
      data: input.lines.map((line, index) => ({
        bomVersionId: id,
        sequence: index + 1,
        componentItemId: line.componentItemId,
        quantity: line.quantity,
        wastePercentage: line.wastePercentage,
        isOptional: false,
        notes: line.notes || null,
      })),
    });
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "BOM_DRAFT_UPDATED",
        entityType: "BomVersion",
        entityId: id,
        details: { productItemId: input.productItemId, componentCount: input.lines.length },
      },
    });
    return { id, status: "DRAFT" as const };
  }, { isolationLevel: "Serializable", timeout: 10000 });
}

/** Soft archive draft rather than deleting physical or historical records. */
export async function archiveExistingDraft(
  id: string,
  expectedUpdatedAt: string,
  actorUserId: string,
) {
  const expected = assertTimestamp(expectedUpdatedAt);
  return prisma.$transaction(async (tx) => {
    if (await tx.workOrder.count({ where: { bomVersionId: id } }) > 0) {
      throw new BomInputError("BOM مرتبط با دستور تولید قابل بایگانی نیست.", 409);
    }
    const changed = await tx.bomVersion.updateMany({
      where: { id, status: "DRAFT", updatedAt: expected },
      data: { status: "OBSOLETE" },
    });
    if (changed.count !== 1) {
      throw new BomInputError("این نسخه قابل بایگانی نیست یا هم‌زمان تغییر کرده است.", 409);
    }
    await tx.auditLog.create({
      data: {
        actorUserId,
        action: "BOM_DRAFT_ARCHIVED",
        entityType: "BomVersion",
        entityId: id,
        details: { reason: "Archived from items catalog" },
      },
    });
    return { id, status: "OBSOLETE" as const };
  }, { isolationLevel: "Serializable", timeout: 10000 });
}
