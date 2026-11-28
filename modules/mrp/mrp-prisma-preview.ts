import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { previewMrp, type MrpOrderLine } from "./mrp-preview";
import { buildMrpSnapshot } from "./mrp-db-snapshot";

// All limits fail closed instead of silently truncating a planning snapshot.
const MAX_ITEMS = 10000;
const MAX_BOMS = 10000;
const MAX_BALANCES = 30000;
const MAX_RESERVATIONS = 30000;

function assertWithinLimit(label: string, size: number, max: number) {
  if (size > max) {
    throw new Error(`MRP snapshot exceeds safe ${label} limit; use scoped planning`);
  }
}

/**
 * Internal read-only snapshot. No stock movements, reservations, orders,
 * updates, raw SQL, migrations or accounting writes.
 * A transaction ensures the selected tables are read from one DB snapshot.
 */
export async function previewMrpFromDatabase(orderLines: MrpOrderLine[]) {
  const asOf = new Date();

  return prisma.$transaction(async (tx) => previewMrp(await readMrpSnapshot(tx, orderLines, asOf)), { isolationLevel: "RepeatableRead", timeout: 15000 });
}

/** Reuse the exact snapshot reader inside a caller-owned transaction. */
export async function readMrpSnapshot(tx: Prisma.TransactionClient, orderLines: MrpOrderLine[], asOf: Date) {
    const items = await tx.item.findMany({
      where: { isActive: true },
      select: {
        id: true,
        sku: true,
        name: true,
        itemType: true,
        baseUnit: true,
        isActive: true,
      },
      take: MAX_ITEMS + 1,
    });
    assertWithinLimit("item", items.length, MAX_ITEMS);

    const boms = await tx.bomVersion.findMany({
      where: { status: "APPROVED" },
      select: {
        id: true,
        status: true,
        effectiveFrom: true,
        effectiveUntil: true,
        productProfile: { select: { itemId: true } },
        lines: {
          select: {
            componentItemId: true,
            quantity: true,
            wastePercentage: true,
            isOptional: true,
          },
          orderBy: { sequence: "asc" },
        },
      },
      take: MAX_BOMS + 1,
    });
    assertWithinLimit("BOM", boms.length, MAX_BOMS);

    const balances = await tx.stockBalance.findMany({
      where: {
        item: { isActive: true },
        location: {
          isActive: true,
          warehouse: { isActive: true },
        },
      },
      select: {
        itemId: true,
        batchId: true,
        status: true,
        quantity: true,
        measurements:{where:{status:"APPROVED"},select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}},
        batch: { select: { itemId: true, qualityStatus: true } },
      },
      take: MAX_BALANCES + 1,
    });
    assertWithinLimit("balance", balances.length, MAX_BALANCES);

    // Subtract ALL active reservations for active items, not only reservations
    // from available/approved batches. This is deliberately conservative.
    const reservations = await tx.stockReservation.findMany({
      where: {
        isActive: true,
        item: { isActive: true },
      },
      select: { itemId: true, quantity: true },
      take: MAX_RESERVATIONS + 1,
    });
    assertWithinLimit("reservation", reservations.length, MAX_RESERVATIONS);

    return buildMrpSnapshot(
      { items, boms, balances, reservations },
      orderLines,
      asOf
    );

}
