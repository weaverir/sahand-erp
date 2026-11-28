import "server-only";

import { prisma } from "@/libs/prisma";
import {
  DocumentStatus,
  MovementType,
  type Prisma,
} from "@/generated/prisma/client";
import type { WarehouseMovementQuery } from "./warehouse-movement-query";

const MAX_WAREHOUSES = 200;

/** Warehouse movement ledger is read-only; drafts are shown separately from posted entries. */
export async function listWarehouseMovements(filters: WarehouseMovementQuery) {
  return prisma.$transaction(async (tx) => {
    if (filters.warehouseId) {
      const selected = await tx.warehouse.findFirst({
        where: { id: filters.warehouseId, isActive: true },
        select: { id: true },
      });
      if (!selected) throw new Error("انبار انتخاب‌شده وجود ندارد یا غیرفعال است.");
    }

    const and: Prisma.StockMovementWhereInput[] = [];
    if (filters.search) {
      and.push({
        OR: [
          { item: { is: { sku: { contains: filters.search, mode: "insensitive" } } } },
          { item: { is: { name: { contains: filters.search, mode: "insensitive" } } } },
          { referenceId: { contains: filters.search, mode: "insensitive" } },
        ],
      });
    }
    if (filters.warehouseId) {
      and.push({
        OR: [
          { sourceLocation: { is: { warehouseId: filters.warehouseId } } },
          { destinationLocation: { is: { warehouseId: filters.warehouseId } } },
        ],
      });
    }
    const where: Prisma.StockMovementWhereInput = {
      ...(and.length ? { AND: and } : {}),
      ...(filters.movementType ? { movementType: filters.movementType as MovementType } : {}),
      ...(filters.status ? { status: filters.status as DocumentStatus } : {}),
    };

    const [rows, total, warehouses] = await Promise.all([
      tx.stockMovement.findMany({
        where,
        select: {
          id: true, movementType: true, status: true, quantity: true,
          referenceType: true, referenceId: true, description: true,
          postedAt: true, createdAt: true,
          item: { select: { sku: true, name: true, baseUnit: true } },
          batch: { select: { batchNumber: true } },
          sourceLocation: {
            select: { code: true, name: true, warehouse: { select: { code: true, name: true } } },
          },
          destinationLocation: {
            select: { code: true, name: true, warehouse: { select: { code: true, name: true } } },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      tx.stockMovement.count({ where }),
      tx.warehouse.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true },
        orderBy: { code: "asc" },
        take: MAX_WAREHOUSES + 1,
      }),
    ]);
    if (warehouses.length > MAX_WAREHOUSES) {
      throw new Error("تعداد انبارها بیشتر از سقف ایمن گزارش است.");
    }

    return {
      movements: rows.map(row => ({
        id: row.id,
        movementType: row.movementType,
        status: row.status,
        quantity: row.quantity.toString(),
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        description: row.description,
        postedAt: row.postedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        item: row.item,
        batchNumber: row.batch?.batchNumber ?? null,
        source: row.sourceLocation,
        destination: row.destinationLocation,
      })),
      warehouses,
      pagination: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.ceil(total / filters.limit),
      },
      asOf: new Date().toISOString(),
    };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
