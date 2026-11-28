import "server-only";

import { prisma } from "@/libs/prisma";
import {
  type BomDraftInput,
  quantityFitsUnit,
  verifyBomApproval,
} from "./bom-draft-policy";

const MAX_APPROVED_BOMS = 10000;

export class BomInputError extends Error {
  constructor(message: string, public readonly statusCode = 422) {
    super(message);
    this.name = "BomInputError";
  }
}

function isConcurrencyConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error.code === "P2002" || error.code === "P2034");
}

/** Read-only paginated list for the dedicated ERP setup screen. */
export async function listBoms(page: number, limit: number) {
  const where = {};
  const [rows, total] = await prisma.$transaction([
    prisma.bomVersion.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        versionNumber: true,
        status: true,
        notes: true,
        createdAt: true,
        updatedAt: true,
        productProfile: {
          select: { item: { select: { id: true, sku: true, name: true, baseUnit: true } } },
        },
        lines: {
          orderBy: { sequence: "asc" },
          select: {
            id: true,
            notes: true,
            componentItemId: true,
            quantity: true,
            wastePercentage: true,
            componentItem: { select: { sku: true, name: true, baseUnit: true } },
          },
        },
      },
    }),
    prisma.bomVersion.count({ where }),
  ]);
  return {
    boms: rows.map((bom) => ({
      id: bom.id,
      versionNumber: bom.versionNumber,
      status: bom.status,
      notes: bom.notes,
      createdAt: bom.createdAt.toISOString(),
      updatedAt: bom.updatedAt.toISOString(),
      product: bom.productProfile.item,
      lines: bom.lines.map((line) => ({
        id: line.id,
        notes: line.notes,
        componentItemId: line.componentItemId,
        quantity: line.quantity.toString(),
        wastePercentage: line.wastePercentage.toString(),
        component: line.componentItem,
      })),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/**
 * Transactional DRAFT creation only. No approval, stock write, or BOM replacement.
 * Uses the Item/Profile/Version/Line models already present in Sahand ERP.
 */
export async function createDraftBom(input: BomDraftInput, actorUserId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const product = await tx.item.findUnique({
          where: { id: input.productItemId },
          select: { id: true, sku: true, itemType: true, isActive: true },
        });
        if (!product || !product.isActive ||
            !["FINISHED_GOOD", "SEMI_FINISHED"].includes(product.itemType)) {
          throw new BomInputError("محصول باید فعال و از نوع نهایی یا نیمه‌ساخته باشد.");
        }

        const ids = input.lines.map((line) => line.componentItemId);
        const components = await tx.item.findMany({
          where: { id: { in: ids }, isActive: true },
          select: { id: true, baseUnit: true },
        });
        if (components.length !== ids.length) {
          throw new BomInputError("یک یا چند ماده اولیه وجود ندارد یا غیرفعال است.");
        }
        const units = new Map(components.map((item) => [item.id, item.baseUnit]));
        for (const line of input.lines) {
          const unit = units.get(line.componentItemId);
          if (!unit || !quantityFitsUnit(line.quantity, unit)) {
            throw new BomInputError("مقدار ماده با واحد پایه ثبت‌شده کالا سازگار نیست.");
          }
        }

        const profile = await tx.productProfile.upsert({
          where: { itemId: product.id },
          create: { itemId: product.id },
          update: {},
          select: { id: true },
        });
        const latest = await tx.bomVersion.findFirst({
          where: { productProfileId: profile.id },
          orderBy: { versionNumber: "desc" },
          select: { versionNumber: true },
        });
        const versionNumber = (latest?.versionNumber ?? 0) + 1;
        if (!Number.isSafeInteger(versionNumber) || versionNumber > 2147483647) {
          throw new BomInputError("شماره نسخه BOM از محدوده مجاز خارج شده است.");
        }
        const bom = await tx.bomVersion.create({
          data: {
            productProfileId: profile.id,
            versionNumber,
            status: "DRAFT",
            notes: input.notes || null,
            lines: {
              create: input.lines.map((line, index) => ({
                sequence: index + 1,
                componentItemId: line.componentItemId,
                quantity: line.quantity,
                wastePercentage: line.wastePercentage,
                notes: line.notes || null,
                isOptional: false,
              })),
            },
          },
          select: { id: true, versionNumber: true, status: true },
        });
        await tx.auditLog.create({
          data: {
            actorUserId,
            action: "BOM_DRAFT_CREATED",
            entityType: "BomVersion",
            entityId: bom.id,
            details: {
              productItemId: product.id,
              productSku: product.sku,
              versionNumber,
              componentCount: input.lines.length,
            },
          },
        });
        return bom;
      }, { isolationLevel: "Serializable", timeout: 10000 });
    } catch (error) {
      if (isConcurrencyConflict(error)) {
        if (attempt < 2) continue;
        throw new BomInputError("تداخل هم‌زمان در ثبت BOM؛ دوباره تلاش کنید.", 409);
      }
      throw error;
    }
  }
  throw new BomInputError("ثبت BOM انجام نشد.", 409);
}

/**
 * Approval is explicit, audited and fail-closed. In this phase, an approved
 * version cannot be replaced: approval of a second version is blocked.
 */
export async function approveDraftBom(id: string, actorUserId: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const draft = await tx.bomVersion.findUnique({
          where: { id },
          select: {
            id: true,
            status: true,
            productProfile: {
              select: {
                itemId: true,
                item: { select: { isActive: true, itemType: true } },
              },
            },
            lines: {
              select: {
                componentItemId: true,
                quantity: true,
                isOptional: true,
                componentItem: { select: { isActive: true, baseUnit: true } },
              },
            },
          },
        });
        if (!draft) throw new BomInputError("BOM پیدا نشد.", 404);
        if (draft.status !== "DRAFT") {
          throw new BomInputError("فقط نسخه پیش‌نویس قابل تأیید است.", 409);
        }
        if (!draft.productProfile.item.isActive ||
            !["FINISHED_GOOD", "SEMI_FINISHED"].includes(draft.productProfile.item.itemType) ||
            draft.lines.length === 0 ||
            draft.lines.some((line) =>
              line.isOptional || !line.componentItem.isActive ||
              !quantityFitsUnit(line.quantity.toString(), line.componentItem.baseUnit))) {
          throw new BomInputError("ساختار BOM یا وضعیت کالاها برای تأیید معتبر نیست.");
        }

        const approved = await tx.bomVersion.findMany({
          where: { status: "APPROVED" },
          take: MAX_APPROVED_BOMS + 1,
          select: {
            productProfile: { select: { itemId: true } },
            lines: { select: { componentItemId: true } },
          },
        });
        if (approved.length > MAX_APPROVED_BOMS) {
          throw new BomInputError("تعداد BOMهای تأییدشده از سقف این ابزار بیشتر است.", 409);
        }
        const graphError = verifyBomApproval(
          {
            productItemId: draft.productProfile.itemId,
            componentItemIds: draft.lines.map((line) => line.componentItemId),
          },
          approved.map((bom) => ({
            productItemId: bom.productProfile.itemId,
            componentItemIds: bom.lines.map((line) => line.componentItemId),
          }))
        );
        if (graphError) throw new BomInputError(graphError, 409);

        const result = await tx.bomVersion.updateMany({
          where: { id, status: "DRAFT" },
          data: { status: "APPROVED" },
        });
        if (result.count !== 1) {
          throw new BomInputError("وضعیت BOM تغییر کرده است؛ صفحه را تازه‌سازی کنید.", 409);
        }
        await tx.auditLog.create({
          data: {
            actorUserId,
            action: "BOM_APPROVED",
            entityType: "BomVersion",
            entityId: id,
            details: { productItemId: draft.productProfile.itemId },
          },
        });
        return { id, status: "APPROVED" as const };
      }, { isolationLevel: "Serializable", timeout: 10000 });
    } catch (error) {
      if (isConcurrencyConflict(error)) {
        if (attempt < 2) continue;
        throw new BomInputError("تداخل هم‌زمان در تأیید BOM؛ دوباره تلاش کنید.", 409);
      }
      throw error;
    }
  }
  throw new BomInputError("تأیید BOM انجام نشد.", 409);
}
