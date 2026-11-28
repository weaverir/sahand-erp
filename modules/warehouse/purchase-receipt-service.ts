import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { ORDER_BASE } from "./purchase-order-policy";
import { PurchaseReceiptError, parsePurchaseReceiptId, purchaseReceiptTotals, serializePurchaseReceiptTotals } from "./purchase-receipt-policy";

export async function purchaseReceiptGrant(actor: string, permission: string, tx?: Prisma.TransactionClient) {
  const grant = await checkPermission({ userId: actor, permission }, tx);
  return grant.allowed && grant.scopes.includes("ALL");
}
export async function requirePurchaseReceiptGrants(tx: Prisma.TransactionClient, actor: string, action?: "create" | "approve") {
  for (const permission of [...ORDER_BASE, ...(action ? [`warehouse.goods_receipt.${action}`] : [])]) {
    if (!await purchaseReceiptGrant(actor, permission, tx)) throw new PurchaseReceiptError("مجوز سراسری برای عملیات رسید سفارش لازم است.", 403);
  }
}
const orderSelect = {
  requestId: true, status: true, revision: true, quantity: true, unit: true, createdByUserId: true, decidedByUserId: true, createdAt: true, decidedAt: true,
  request: { select: { id: true, status: true, revision: true, requestedByUserId: true, decidedByUserId: true, createdAt: true, decidedAt: true, unit: true, quantity: true, itemId: true, supplierId: true, itemSku: true, supplierCode: true,
    item: { select: { sku: true, name: true, isActive: true, baseUnit: true } }, supplier: { select: { code: true, name: true, isActive: true } } } },
} as const;
export async function loadPurchaseReceiptEvidence(tx: Prisma.TransactionClient, requestId: string) {
  const order = await tx.warehousePurchaseOrder.findUnique({ where: { requestId }, select: orderSelect });
  if (!order) throw new PurchaseReceiptError("سفارش خرید پیدا نشد.", 404);
  const receipts = await tx.goodsReceipt.findMany({ where: { purchaseOrderRequestId: requestId, status: { in: ["DRAFT", "POSTED"] } }, take: 501, orderBy: { id: "asc" }, select: {
    id: true, supplierId: true, status: true, purchaseReceiptCreatedByUserId: true,
    lines: { take: 31, orderBy: { lineNumber: "asc" }, select: { itemId: true, quantity: true } },
  } });
  return { order, receipts };
}
export async function readPurchaseReceiptProgress(actor: string, rawId: unknown) {
  const id = parsePurchaseReceiptId(rawId);
  return prisma.$transaction(async tx => {
    await requirePurchaseReceiptGrants(tx, actor);
    const { order, receipts } = await loadPurchaseReceiptEvidence(tx, id);
    const totals = serializePurchaseReceiptTotals(purchaseReceiptTotals(order, receipts));
    return { requestId: id, itemId: order.request.itemId, supplierId: order.request.supplierId, itemSku: order.request.itemSku, itemName: order.request.item.name, supplierName: order.request.supplier.name, unit: order.unit, ...totals };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
