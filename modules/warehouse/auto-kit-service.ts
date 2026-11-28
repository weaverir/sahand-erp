import "server-only";
import { prisma } from "@/libs/prisma";
import { prepareMaterialKit, MaterialKitError } from "@/modules/warehouse/material-kit-service";
import { getIssuableKit } from "@/modules/warehouse/material-kit-policy";
import { planWorkOrderKits } from "@/modules/production/material-kit-plan";
import { identifier, plainObject } from "@/modules/production/execution-policy";

export function parseAutoKitRequest(raw: unknown) {
  const v = plainObject(raw, ["workOrderId", "sourceLocationId", "receiverUserId"]);
  return { workOrderId: identifier(v.workOrderId), sourceLocationId: identifier(v.sourceLocationId), receiverUserId: identifier(v.receiverUserId) };
}
/** One click queues each physical 100-piece kit sequentially. Each kit has its OWN serializable stock-reservation transaction.
 * Partial progress is explicit and retry-safe. We never invent stock for meters/kilograms. */
export async function autoPrepareWorkOrderKits(input: ReturnType<typeof parseAutoKitRequest>, actorId: string) {
  const order = await prisma.workOrder.findUnique({ where: { id: input.workOrderId }, select: {
    id: true, orderNumber: true, status: true, plannedQuantity: true,
    bomVersion: { select: { status: true, lines: { orderBy: { sequence: "asc" }, select: {
      componentItemId: true, quantity: true, wastePercentage: true, isOptional: true,
      componentItem: { select: { sku: true, name: true, baseUnit: true, isActive: true } },
    } } } },
  } });
  if (!order) throw new MaterialKitError("دستور تولید پیدا نشد.", 404);
  if (order.bomVersion.lines.some(row => row.isOptional || !row.componentItem.isActive)) throw new MaterialKitError("مواد اختیاری یا غیرفعال BOM باید پیش از آماده‌سازی تعیین تکلیف شوند.");
  let plan: ReturnType<typeof planWorkOrderKits>;
  try { plan = planWorkOrderKits({
    workOrderId: order.id, orderNumber: order.orderNumber, status: order.status,
    plannedQuantity: order.plannedQuantity.toString(), bomStatus: order.bomVersion.status,
    materials: order.bomVersion.lines.map(row => ({
      itemId: row.componentItemId, sku: row.componentItem.sku, name: row.componentItem.name,
      unit: row.componentItem.baseUnit, perFinishedUnit: row.quantity.toString(), wastePercentage: row.wastePercentage.toString(),
    })),
  });
  // Validate ALL kit units before reserving anything.
  for (const kit of plan.kits) getIssuableKit({
    workOrderId: order.id, orderNumber: order.orderNumber, status: order.status,
    plannedQuantity: order.plannedQuantity.toString(), bomStatus: order.bomVersion.status,
    materials: order.bomVersion.lines.map(row => ({ itemId: row.componentItemId, sku: row.componentItem.sku, name: row.componentItem.name,
      unit: row.componentItem.baseUnit, perFinishedUnit: row.quantity.toString(), wastePercentage: row.wastePercentage.toString() })),
  }, kit.sequence);
  } catch (error) { throw new MaterialKitError(error instanceof Error ? error.message : "برنامه مواد معتبر نیست.", 409); }
  const created: number[] = [], already: number[] = [];
  for (const kit of plan.kits) {
    const current = await prisma.materialIssueKit.findFirst({
      where: { workOrderId: order.id, sequence: kit.sequence, status: { not: "CANCELLED" } },
      select: { receiverUserId: true, sourceLocationId: true, status: true },
    });
    if (current) {
      if (current.receiverUserId !== input.receiverUserId || current.sourceLocationId !== input.sourceLocationId) {
        return { total: plan.kits.length, created, already, stoppedAt: kit.sequence, error: "برای این شماره کیت، بسته‌ای با انبار یا تحویل‌گیرنده متفاوت وجود دارد. ادامه متوقف شد." };
      }
      if(current.status==="WAITING_MATERIALS")return {total:plan.kits.length,created,already,stoppedAt:kit.sequence,error:"کیت در انتظار مواد است؛ از کارتابل کیت، تکمیل رزرو را اجرا کنید."};
      already.push(kit.sequence); continue;
    }
    try {
      await prepareMaterialKit({ ...input, sequence: kit.sequence }, actorId);
      created.push(kit.sequence);
    } catch (error) {
      // A simultaneous request may have created this kit after the initial check.
      const concurrent = await prisma.materialIssueKit.findFirst({ where: {
        workOrderId: order.id, sequence: kit.sequence, status: { not: "CANCELLED" },
      }, select: { receiverUserId: true, sourceLocationId: true, status: true } });
      if (concurrent && concurrent.status!=="WAITING_MATERIALS" && concurrent.receiverUserId === input.receiverUserId && concurrent.sourceLocationId === input.sourceLocationId) {
        already.push(kit.sequence); continue;
      }
      return { total: plan.kits.length, created, already, stoppedAt: kit.sequence,
        error: error instanceof Error ? error.message : "رزرو کیت ممکن نشد." };
    }
  }
  return { total: plan.kits.length, created, already, stoppedAt: null, error: null };
}
