import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import { MAX_PURCHASE_REQUESTS, MAX_RECEIPTS_PER_ORDER, MRP_PURCHASE_GRANTS, MrpPurchaseError, summarizeMrpPurchases, type PurchaseExclusionStage } from "./mrp-purchase-policy";

export async function readMrpPurchases(actor: string, itemId: string) {
  return prisma.$transaction(async tx => {
    for (const permission of MRP_PURCHASE_GRANTS) {
      const grant = await checkPermission({ userId: actor, permission }, tx);
      if (!grant.allowed || !grant.scopes.includes("ALL")) throw new MrpPurchaseError("مجوز سراسری مشاهده خرید و تولید لازم است.", 403);
    }
    const create = await checkPermission({ userId: actor, permission: "warehouse.purchase_request.create" }, tx);
    const {item,totals}=await loadMrpPurchaseSummary(tx,itemId);
    return { itemId: item.id, sku: item.sku, name: item.name, unit: item.baseUnit, canCreate: create.allowed && create.scopes.includes("ALL"), asOf: new Date().toISOString(), ...totals };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}

/** Internal snapshot reader: caller must enforce MRP_PURCHASE_GRANTS. */
export async function loadMrpPurchaseSummary(tx:Prisma.TransactionClient,itemId:string,excludeRequestId?:string,excludeStage:PurchaseExclusionStage="PENDING_REQUEST"){
    const item = await tx.item.findUnique({ where: { id: itemId }, select: { id: true, sku: true, name: true, baseUnit: true, isActive: true } });
    if (!item || !item.isActive) throw new MrpPurchaseError("کالای فعال پیدا نشد.", 404);
    // Each request contributes to exactly one stage. Closed orders and denied requests are excluded.
    const rows = await tx.warehousePurchaseRequest.findMany({
      where: { itemId, supplyCycleClosedAt: null, status: { in: ["PENDING", "APPROVED"] }, OR: [{ order: null }, { order: { is: { status: { in: ["PENDING", "APPROVED"] } } } }] },
      take: MAX_PURCHASE_REQUESTS + 1, orderBy: { id: "asc" },
      select: { id: true, itemId: true, supplierId: true, itemSku: true, supplierCode: true, unit: true, quantity: true, status: true, revision: true, requestedByUserId: true, decidedByUserId: true, createdAt: true, decidedAt: true,
        item: { select: { sku: true, baseUnit: true, isActive: true } }, supplier: { select: { code: true, isActive: true } },
        order: { select: { requestId: true, status: true, revision: true, unit: true, quantity: true, createdByUserId: true, decidedByUserId: true, createdAt: true, decidedAt: true,
          receipts: { where: { status: { in: ["DRAFT", "POSTED"] } }, take: MAX_RECEIPTS_PER_ORDER + 1, orderBy: { id: "asc" }, select: { id: true, supplierId: true, status: true, purchaseReceiptCreatedByUserId: true, lines: { take: 31, orderBy: { lineNumber: "asc" }, select: { itemId: true, quantity: true } } } },
        } },
      },
    });
    const totals = summarizeMrpPurchases(item, rows, excludeRequestId, excludeStage);
  return {item,totals};
}
