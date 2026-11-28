import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { parseRoutingDraft } from "./routing-policy";
import { identifier } from "./execution-policy";

export class RoutingError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "RoutingError"; }
}
function fail(message: string, statusCode = 409): never { throw new RoutingError(message, statusCode); }
function errorCode(error: unknown, code: string) { return !!error && typeof error === "object" && "code" in error && error.code === code; }
async function transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let i = 0; i < 3; i++) {
    try { return await prisma.$transaction(work, { isolationLevel: "Serializable", timeout: 20000 }); }
    catch (error) {
      if (errorCode(error, "P2034") && i < 2) continue;
      if (errorCode(error, "P2034") || errorCode(error, "P2002")) fail("هم‌زمان تغییر دیگری رخ داده است؛ فهرست را تازه کنید.");
      throw error;
    }
  }
  return fail("ثبت مسیر تولید ممکن نشد.");
}

export async function getRoutingOverview() {
  const [products, versions] = await Promise.all([
    prisma.productProfile.findMany({
      take: 300, orderBy: [{ item: { name: "asc" } }, { id: "asc" }],
      select: { id: true, item: { select: { id: true, sku: true, name: true, isActive: true, baseUnit: true } } },
    }),
    prisma.routingVersion.findMany({
      take: 250, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, productProfileId: true, versionNumber: true, status: true, notes: true, createdByUserId: true,
        approvedByUserId: true, approvedAt: true, createdAt: true,
        productProfile: { select: { item: { select: { sku: true, name: true } } } },
        steps: { orderBy: { sequence: "asc" }, select: { id: true, sequence: true, operationCode: true, operationName: true,
          workCenterCode: true, inputUnit: true, outputUnit: true, incomingMultiplier: true, requiresQC: true, operatorReview: true, instructions: true } },
      },
    }),
  ]);
  return {
    products,
    versions: versions.map(v => ({ ...v, approvedAt: v.approvedAt?.toISOString() ?? null,
      createdAt: v.createdAt.toISOString(),
      steps: v.steps.map(step => ({ ...step, incomingMultiplier: step.incomingMultiplier?.toString() ?? null })) })),
    truncated: { products: products.length === 300, versions: versions.length === 250 },
  };
}

/** New version is frozen at creation: edits require a fresh version and independent approval. */
export async function createRoutingDraft(raw: unknown, actor: string) {
  let input: ReturnType<typeof parseRoutingDraft>;
  try { input = parseRoutingDraft(raw); }
  catch (error) { fail(error instanceof Error ? error.message : "درخواست نامعتبر است.", 400); }
  return transaction(async tx => {
    const [profile, latest] = await Promise.all([
      tx.productProfile.findUnique({ where: { id: input.productProfileId }, select: { id: true, item: { select: { isActive: true } } } }),
      tx.routingVersion.findFirst({ where: { productProfileId: input.productProfileId }, orderBy: { versionNumber: "desc" }, select: { versionNumber: true } }),
    ]);
    if (!profile || !profile.item.isActive) fail("محصول فعال با این شناسه پیدا نشد.");
    if ((latest?.versionNumber ?? 0) >= 100000) fail("سقف نسخه‌های فرآیند تولید تکمیل شده است.");
    const created = await tx.routingVersion.create({ data: {
      productProfileId: input.productProfileId, versionNumber: (latest?.versionNumber ?? 0) + 1,
      status: "DRAFT", notes: input.notes, createdByUserId: actor,
      steps: { create: input.steps.map(step => ({ ...step, independentQcRequired: step.requiresQC })) },
    }, select: { id: true, versionNumber: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCT_ROUTING_DRAFT_CREATED",
      entityType: "RoutingVersion", entityId: created.id,
      details: { productProfileId: input.productProfileId, version: created.versionNumber,
        steps: input.steps.map(s => ({ sequence: s.sequence, operationCode: s.operationCode, inputUnit: s.inputUnit,
          outputUnit: s.outputUnit, incomingMultiplier: s.incomingMultiplier, operatorReview: s.operatorReview, requiresQC: s.requiresQC })) } } });
    return created;
  });
}

/** Approval does not edit versions already used by WorkOrders; old versions stay addressable. */
export async function approveRoutingVersion(id: string, actor: string) {
  try { identifier(id); } catch { fail("شناسه فرآیند معتبر نیست.", 400); }
  return transaction(async tx => {
    const row = await tx.routingVersion.findUnique({ where: { id }, select: {
      id: true, productProfileId: true, versionNumber: true, status: true, createdByUserId: true,
      steps: { orderBy: { sequence: "asc" }, select: { sequence: true, inputUnit: true, outputUnit: true, incomingMultiplier: true, operatorReview: true, requiresQC: true, independentQcRequired: true, qualityPlan: { select: { required: true } } } },
    } });
    if (!row) fail("نسخه فرآیند پیدا نشد.", 404);
    if (row.status !== "DRAFT") fail("این نسخه قبلاً تعیین تکلیف شده است.");
    if (!row.createdByUserId || row.createdByUserId === actor) fail("ثبت‌کننده نمی‌تواند نسخه خودش را تأیید کند.", 403);
    if (!row.steps.length || row.steps.some((s, index) => s.sequence !== index + 1 || !s.inputUnit || !s.outputUnit ||
      (s.operatorReview && (s.requiresQC || index === row.steps.length - 1)) ||
      (index === 0 && s.incomingMultiplier !== null) ||
      (index > 0 && ((row.steps[index - 1].outputUnit === s.inputUnit && s.incomingMultiplier !== null) ||
        (row.steps[index - 1].outputUnit !== s.inputUnit && s.incomingMultiplier === null))))) {
      fail("تعریف واحدها یا نسبت انتقال در این نسخه ناقص است.");
    }
    if (row.steps.some(s => s.independentQcRequired && !s.qualityPlan?.required)) fail("برای عملیات دارای کنترل کیفیت اجباری ابتدا طرح بازرسی ثبت کنید.");
    const active = await tx.routingVersion.findMany({ where: { productProfileId: row.productProfileId, status: "APPROVED" },
      select: { id: true, versionNumber: true } });
    if (active.some(v => v.versionNumber >= row.versionNumber)) fail("نسخه قدیمی را نمی‌توان بعد از نسخه جدید تصویب کرد.");
    // Soft-retire only metadata; associated routing steps and historical work-order references are immutable.
    await tx.routingVersion.updateMany({ where: { productProfileId: row.productProfileId, status: "APPROVED" },
      data: { status: "OBSOLETE" } });
    const updated = await tx.routingVersion.updateMany({ where: { id, status: "DRAFT" },
      data: { status: "APPROVED", approvedAt: new Date(), approvedByUserId: actor } });
    if (updated.count !== 1) fail("نسخه هم‌زمان تعیین تکلیف شده است.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCT_ROUTING_APPROVED",
      entityType: "RoutingVersion", entityId: id, details: { productProfileId: row.productProfileId,
        version: row.versionNumber, supersededVersions: active.map(v => v.versionNumber) } } });
    return { id, status: "APPROVED" as const, versionNumber: row.versionNumber };
  });
}
