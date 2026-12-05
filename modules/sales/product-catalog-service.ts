import "server-only";

import { prisma } from "@/libs/prisma";
import { checkPermission } from "@/modules/permissions/access-control";
import {
  projectStockAvailability,
  type AvailabilityInput,
} from "@/modules/warehouse/stock-availability-policy";
import {
  resolveBomReadiness,
  resolveProductReadiness,
  resolveRoutingReadiness,
  SalesProductCatalogError,
  type SalesProductCatalogQuery,
} from "./product-catalog-policy";

const PAGE_SIZE = 24;
const MAX_RELATED_VERSIONS = 2;
const MAX_RELATED_STOCK_ROWS = 15000;

function requireGlobalGrant(
  grant: { allowed: boolean; scopes: readonly string[] },
  label: string,
) {
  if (!grant.allowed || !grant.scopes.includes("ALL")) {
    throw new SalesProductCatalogError(`برای مشاهده ${label} مجوز سراسری لازم است.`, 403);
  }
}

/**
 * Read-only sales projection of active finished goods.
 * Only effective APPROVED BOMs and APPROVED routing versions are exposed.
 * All Decimal values are serialized as strings before leaving the DAL.
 */
export async function readSalesProductCatalog(
  actorUserId: string,
  query: SalesProductCatalogQuery,
) {
  return prisma.$transaction(async (tx) => {
    const [salesGrant, itemGrant, productionGrant, warehouseGrant] = await Promise.all([
      checkPermission({ userId: actorUserId, permission: "sales.sales_order.view" }, tx),
      checkPermission({ userId: actorUserId, permission: "items.items.view" }, tx),
      checkPermission({ userId: actorUserId, permission: "production.work_order.view" }, tx),
      checkPermission({ userId: actorUserId, permission: "warehouse.stock.view" }, tx),
    ]);

    requireGlobalGrant(salesGrant, "کاتالوگ فروش");
    requireGlobalGrant(itemGrant, "اطلاعات کالاها");
    requireGlobalGrant(productionGrant, "ساختار فنی و مسیر تولید");

    // Inventory is an independent, optional read capability. A non-global or
    // denied warehouse grant must never trigger stock queries or hide the catalog.
    const inventoryAccess = warehouseGrant.allowed && warehouseGrant.scopes.includes("ALL");

    const asOf = new Date();
    const where = {
      isActive: true,
      itemType: "FINISHED_GOOD" as const,
      ...(query.q
        ? {
            OR: [
              { sku: { contains: query.q, mode: "insensitive" as const } },
              { name: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const total = await tx.item.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(query.page, totalPages);

    const rows = await tx.item.findMany({
      where,
      orderBy: [{ sku: "asc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        sku: true,
        name: true,
        description: true,
        baseUnit: true,
        productProfile: {
          select: {
            connectorFrom: true,
            connectorTo: true,
            cableLengthMm: true,
            conductorMaterial: true,
            jacketMaterial: true,
            ratedPowerW: true,
            ratedCurrentA: true,
            supportsData: true,
            hasChip: true,
            chipModel: true,
            technicalNotes: true,
            bomVersions: {
              where: {
                status: "APPROVED",
                AND: [
                  { OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: asOf } }] },
                  { OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: asOf } }] },
                ],
              },
              orderBy: [{ versionNumber: "desc" }, { id: "desc" }],
              take: MAX_RELATED_VERSIONS,
              select: {
                id: true,
                versionNumber: true,
                lines: {
                  orderBy: { sequence: "asc" },
                  select: {
                    id: true,
                    quantity: true,
                    wastePercentage: true,
                    isOptional: true,
                    componentItem: {
                      select: { sku: true, name: true, baseUnit: true },
                    },
                  },
                },
              },
            },
            routingVersions: {
              where: { status: "APPROVED" },
              orderBy: [{ versionNumber: "desc" }, { id: "desc" }],
              take: MAX_RELATED_VERSIONS,
              select: {
                id: true,
                versionNumber: true,
                steps: {
                  orderBy: { sequence: "asc" },
                  select: {
                    id: true,
                    sequence: true,
                    operationCode: true,
                    operationName: true,
                    workCenterCode: true,
                    requiresQC: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const inventoryByItem = new Map<string, ReturnType<typeof projectStockAvailability>>();
    if (inventoryAccess && rows.length > 0) {
      const itemIds = rows.map((item) => item.id);
      const [balances, reservations] = await Promise.all([
        tx.stockBalance.findMany({
          where: { itemId: { in: itemIds } },
          select: {
            itemId: true,
            quantity: true,
            status: true,
            batchId: true,
            batch: { select: { itemId: true, qualityStatus: true } },
            location: {
              select: {
                isActive: true,
                warehouse: { select: { isActive: true } },
              },
            },
            measurements: {
              where: { status: "APPROVED" },
              select: {
                status: true,
                verifiedRemaining: true,
                unverifiedBookQuantity: true,
              },
            },
          },
          take: MAX_RELATED_STOCK_ROWS + 1,
        }),
        tx.stockReservation.findMany({
          where: { itemId: { in: itemIds }, isActive: true },
          select: {
            itemId: true,
            quantity: true,
            batchId: true,
            batch: { select: { itemId: true } },
          },
          take: MAX_RELATED_STOCK_ROWS + 1,
        }),
      ]);

      if (balances.length > MAX_RELATED_STOCK_ROWS || reservations.length > MAX_RELATED_STOCK_ROWS) {
        throw new Error("Sales inventory snapshot exceeds safe related-row limit.");
      }

      const balancesByItem = new Map<string, AvailabilityInput["balances"]>();
      const reservationsByItem = new Map<string, AvailabilityInput["reservations"]>();

      for (const row of balances) {
        const bucket = balancesByItem.get(row.itemId) ?? [];
        bucket.push({
          quantity: row.quantity.toString(),
          status: row.status,
          batchId: row.batchId,
          batch: row.batch,
          locationActive: row.location.isActive,
          warehouseActive: row.location.warehouse.isActive,
          measurement: row.measurements.length === 1
            ? {
                status: row.measurements[0].status,
                verifiedRemaining: row.measurements[0].verifiedRemaining?.toString() ?? null,
                unverifiedBookQuantity: row.measurements[0].unverifiedBookQuantity?.toString() ?? null,
              }
            : null,
        });
        balancesByItem.set(row.itemId, bucket);
      }

      for (const row of reservations) {
        const bucket = reservationsByItem.get(row.itemId) ?? [];
        bucket.push({
          quantity: row.quantity.toString(),
          batchId: row.batchId,
          batch: row.batch,
        });
        reservationsByItem.set(row.itemId, bucket);
      }

      for (const item of rows) {
        inventoryByItem.set(item.id, projectStockAvailability({
          itemId: item.id,
          sku: item.sku,
          name: item.name,
          itemType: "FINISHED_GOOD",
          baseUnit: item.baseUnit,
          balances: balancesByItem.get(item.id) ?? [],
          reservations: reservationsByItem.get(item.id) ?? [],
        }));
      }
    }

    const products = rows.map((item) => {
      const profile = item.productProfile;
      const bomVersions = profile?.bomVersions ?? [];
      const routingVersions = profile?.routingVersions ?? [];
      const bom = bomVersions.length === 1 ? bomVersions[0] : null;
      const routing = routingVersions.length === 1 ? routingVersions[0] : null;
      const bomReadiness = resolveBomReadiness({
        versionCount: bomVersions.length,
        lineCount: bom?.lines.length ?? 0,
        hasOptionalLines: bom?.lines.some((line) => line.isOptional) ?? false,
      });
      const routingReadiness = resolveRoutingReadiness({
        versionCount: routingVersions.length,
        stepCount: routing?.steps.length ?? 0,
      });
      const readiness = resolveProductReadiness(bomReadiness, routingReadiness);

      return {
        id: item.id,
        sku: item.sku,
        name: item.name,
        description: item.description,
        baseUnit: item.baseUnit,
        inventory: inventoryByItem.get(item.id) ?? null,
        readiness,
        bomReadiness,
        routingReadiness,
        profile: profile
          ? {
              connectorFrom: profile.connectorFrom,
              connectorTo: profile.connectorTo,
              cableLengthMm: profile.cableLengthMm,
              conductorMaterial: profile.conductorMaterial,
              jacketMaterial: profile.jacketMaterial,
              ratedPowerW: profile.ratedPowerW?.toString() ?? null,
              ratedCurrentA: profile.ratedCurrentA?.toString() ?? null,
              supportsData: profile.supportsData,
              hasChip: profile.hasChip,
              chipModel: profile.chipModel,
              technicalNotes: profile.technicalNotes,
            }
          : null,
        bom: bom
          ? {
              versionNumber: bom.versionNumber,
              lines: bom.lines.map((line) => ({
                id: line.id,
                sku: line.componentItem.sku,
                name: line.componentItem.name,
                unit: line.componentItem.baseUnit,
                quantityPerFinishedUnit: line.quantity.toString(),
                wastePercentage: line.wastePercentage.toString(),
                isOptional: line.isOptional,
              })),
            }
          : null,
        routing: routing
          ? {
              versionNumber: routing.versionNumber,
              steps: routing.steps.map((step) => ({
                id: step.id,
                sequence: step.sequence,
                operationCode: step.operationCode,
                operationName: step.operationName,
                workCenterCode: step.workCenterCode,
                requiresQC: step.requiresQC,
              })),
            }
          : null,
      };
    });

    return {
      products,
      inventoryAccess,
      inventoryAsOf: inventoryAccess ? asOf.toISOString() : null,
      query: { q: query.q, page },
      pagination: { page, pageSize: PAGE_SIZE, total, totalPages },
    };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
