import "server-only";

import { prisma } from "@/libs/prisma";
import {
  projectStockAvailability,
  type AvailabilityInput,
} from "./stock-availability-policy";

export type WarehouseReadFilters = {
  page: number;
  limit: number;
  search?: string;
  itemType?: string;
  warehouseId?: string;
};

const MAX_WAREHOUSES = 200;
const MAX_RELATED_ROWS = 15000;

function assertNotTruncated(label: string, size: number, max: number) {
  if (size > max) throw new Error(`Warehouse ${label} result exceeds safe limit`);
}

/** Read-only, consistent ledger snapshot. No create/update/delete calls. */
export async function listWarehouseAvailability(filters: WarehouseReadFilters) {
  return prisma.$transaction(async (tx) => {
    const asOf = new Date();
    const where = {
      isActive: true,
      ...(filters.itemType ? { itemType: filters.itemType as never } : {}),
      ...(filters.search ? {
        OR: [
          { sku: { contains: filters.search, mode: "insensitive" as const } },
          { name: { contains: filters.search, mode: "insensitive" as const } },
        ],
      } : {}),
    };

    const [items, total, warehouses] = await Promise.all([
      tx.item.findMany({
        where,
        select: { id: true, sku: true, name: true, itemType: true, baseUnit: true },
        orderBy: [{ sku: "asc" }, { id: "asc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      tx.item.count({ where }),
      tx.warehouse.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { code: "asc" },
        take: MAX_WAREHOUSES + 1,
      }),
    ]);
    assertNotTruncated("warehouse", warehouses.length, MAX_WAREHOUSES);

    if (filters.warehouseId && !warehouses.some(w => w.id === filters.warehouseId)) {
      throw new Error("Selected warehouse does not exist or is inactive");
    }

    if (items.length === 0) {
      return { items: [], warehouses, pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) }, asOf: asOf.toISOString() };
    }

    const itemIds = items.map(item => item.id);
    const locationFilter = filters.warehouseId
      ? { location: { warehouseId: filters.warehouseId } }
      : {};

    const [balances, reservations] = await Promise.all([
      tx.stockBalance.findMany({
        where: { itemId: { in: itemIds }, ...locationFilter },
        select: {
          itemId: true, quantity: true, status: true, batchId: true,
          measurements:{where:{status:"APPROVED"},select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}},
          batch: { select: { itemId: true, qualityStatus: true } },
          location: { select: { isActive: true, warehouse: { select: { isActive: true } } } },
        },
        take: MAX_RELATED_ROWS + 1,
      }),
      tx.stockReservation.findMany({
        where: { itemId: { in: itemIds }, isActive: true, ...locationFilter },
        select: {
          itemId: true, quantity: true, batchId: true,
          batch: { select: { itemId: true } },
        },
        take: MAX_RELATED_ROWS + 1,
      }),
    ]);
    assertNotTruncated("balance", balances.length, MAX_RELATED_ROWS);
    assertNotTruncated("reservation", reservations.length, MAX_RELATED_ROWS);

    const balancesByItem = new Map<string, AvailabilityInput["balances"]>();
    const reservationsByItem = new Map<string, AvailabilityInput["reservations"]>();
    for (const row of balances) {
      const bucket = balancesByItem.get(row.itemId) ?? [];
      bucket.push({
        quantity: row.quantity.toString(), status: row.status, batchId: row.batchId,
        batch: row.batch, locationActive: row.location.isActive,
        warehouseActive: row.location.warehouse.isActive,
        measurement:row.measurements.length===1?{
          status:row.measurements[0].status,
          verifiedRemaining:row.measurements[0].verifiedRemaining?.toString()??null,
          unverifiedBookQuantity:row.measurements[0].unverifiedBookQuantity?.toString()??null,
        }:null,
      });
      balancesByItem.set(row.itemId, bucket);
    }
    for (const row of reservations) {
      const bucket = reservationsByItem.get(row.itemId) ?? [];
      bucket.push({ quantity: row.quantity.toString(), batchId: row.batchId, batch: row.batch });
      reservationsByItem.set(row.itemId, bucket);
    }

    return {
      items: items.map(item => projectStockAvailability({
        ...item,
        itemId: item.id,
        balances: balancesByItem.get(item.id) ?? [],
        reservations: reservationsByItem.get(item.id) ?? [],
      })),
      warehouses,
      pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
      asOf: asOf.toISOString(),
    };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}

/** The active reservation trail is observable but cannot be edited here. */
export async function listWarehouseReservations(filters: Pick<WarehouseReadFilters, "page" | "limit" | "search" | "warehouseId">) {
  return prisma.$transaction(async (tx) => {
    if (filters.warehouseId) {
      const warehouse = await tx.warehouse.findFirst({ where: { id: filters.warehouseId, isActive: true }, select: { id: true } });
      if (!warehouse) throw new Error("Selected warehouse does not exist or is inactive");
    }
    const where = {
      isActive: true,
      ...(filters.warehouseId ? { location: { warehouseId: filters.warehouseId } } : {}),
      ...(filters.search ? {
        OR: [
          { item: { sku: { contains: filters.search, mode: "insensitive" as const } } },
          { item: { name: { contains: filters.search, mode: "insensitive" as const } } },
          { referenceId: { contains: filters.search, mode: "insensitive" as const } },
        ],
      } : {}),
    };
    const [rows, total, warehouses] = await Promise.all([
      tx.stockReservation.findMany({
        where,
        select: {
          id: true, quantity: true, referenceType: true, referenceId: true,
          createdAt: true, batchId: true,
          item: { select: { id: true, sku: true, name: true, baseUnit: true } },
          location: { select: { id: true, code: true, name: true,
            warehouse: { select: { id: true, code: true, name: true } } } },
          batch: { select: { batchNumber: true } },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      tx.stockReservation.count({ where }),
      tx.warehouse.findMany({ where: { isActive: true }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" }, take: MAX_WAREHOUSES + 1 }),
    ]);
    assertNotTruncated("warehouse", warehouses.length, MAX_WAREHOUSES);
    return {
      warehouses,
      reservations: rows.map(row => ({
        id: row.id, quantity: row.quantity.toString(),
        referenceType: row.referenceType, referenceId: row.referenceId,
        createdAt: row.createdAt.toISOString(),
        item: row.item, location: row.location,
        batchNumber: row.batch?.batchNumber ?? null,
      })),
      pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.ceil(total / filters.limit) },
      asOf: new Date().toISOString(),
    };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
