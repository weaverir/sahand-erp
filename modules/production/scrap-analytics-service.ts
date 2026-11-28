import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { identifier, type Unit } from "./execution-policy";
import { assertScrapReview, assertScrapSource, confirmedScrapBreakdown, descriptiveShiftRate, parseScrapProposal, parseScrapReview } from "./scrap-analytics-policy";

export class ScrapAnalyticsError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "ScrapAnalyticsError"; }
}
function fail(message: string, statusCode = 409): never { throw new ScrapAnalyticsError(message, statusCode); }
function hasCode(error: unknown, value: string) { return error !== null && typeof error === "object" && "code" in error && error.code === value; }
const TX = { isolationLevel: "Serializable" as const, timeout: 20000 };
async function serializable<T>(job: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let retry = 0; retry < 3; retry++) {
    try { return await prisma.$transaction(job, TX); }
    catch (error) {
      if (hasCode(error, "P2034") && retry < 2) continue;
      if (hasCode(error, "P2034") || hasCode(error, "P2002")) fail("اطلاعات هم‌زمان تغییر کرده است؛ پس از تازه‌سازی دوباره بررسی کنید.");
      throw error;
    }
  }
  throw new ScrapAnalyticsError("ثبت عملیات ناموفق بود.");
}

async function loadVerifiedSource(tx: Prisma.TransactionClient, handoffId: string, sourceType: "OUTPUT" | "MATERIAL", sourceId: string) {
  const handoff = await tx.productionStationHandoff.findUnique({ where: { id: handoffId }, select: {
    id: true, status: true, rejectedQuantity: true, outputUnit: true,
    assignment: { select: { operatorUserId: true, session: { select: { supervisorUserId: true } } } },
  } });
  if (!handoff) fail("ایستگاه موردنظر وجود ندارد.", 404);
  if (sourceType === "OUTPUT") {
    if (sourceId !== handoff.id || !handoff.rejectedQuantity) fail("ضایعات خروجی این ایستگاه پیدا نشد.", 404);
    return { handoff, sourceStatus: handoff.status, quantity: handoff.rejectedQuantity.toString(), unit: handoff.outputUnit as Unit };
  }
  const material = await tx.productionMaterialReportLine.findUnique({ where: { id: sourceId }, select: {
    scrapQuantity: true, report: { select: { handoffId: true, status: true } },
    kitLine: { select: { item: { select: { baseUnit: true } } } },
  } });
  if (!material || material.report.handoffId !== handoffId) fail("ردیف ضایعات به این ایستگاه تعلق ندارد.", 404);
  return { handoff, sourceStatus: material.report.status, quantity: material.scrapQuantity.toString(), unit: material.kitLine.item.baseUnit as Unit };
}

/** Read-only descriptive observations; no pay, penalty, employee ranking or inventory change. */
export async function getProductionScrapOverview(days = 30) {
  if (![7, 30, 90].includes(days)) fail("بازه گزارش معتبر نیست.", 400);
  const since = new Date(Date.now() - days * 86400000);
  const [assignments, handoffs, cases] = await Promise.all([
    prisma.productionMachineAssignment.findMany({ where: { session: { startsAt: { gte: since } } },
      orderBy: { createdAt: "desc" }, take: 120, select: {
        id: true, operator: { select: { fullName: true } }, machine: { select: { name: true, code: true } },
        session: { select: { startsAt: true, endsAt: true, workDate: true,
          workOrder: { select: { orderNumber: true } } } },
        downtimes: { select: { startsAt: true, endsAt: true, status: true, reason: true } },
        handoffs: { where: { status: "VERIFIED", materialReports: { some: { status: "VERIFIED" } } }, select: {
          routingStepId: true, outputUnit: true, goodQuantity: true, rejectedQuantity: true,
        } },
      } }),
    prisma.productionStationHandoff.findMany({ where: { status: "VERIFIED", verifiedAt: { gte: since } },
      orderBy: [{ verifiedAt: "desc" }, { id: "desc" }], take: 200, select: {
        id: true, outputUnit: true, rejectedQuantity: true, status: true,
        kit: { select: { sequence: true, workOrder: { select: { orderNumber: true } } } },
        routingStep: { select: { operationName: true } },
        assignment: { select: { operatorUserId: true, operator: { select: { fullName: true } },
          session: { select: { supervisorUserId: true } } } },
        materialReports: { where: { status: "VERIFIED" }, take: 1, select: { id: true, lines: { select: {
          id: true, scrapQuantity: true, kitLine: { select: { item: { select: { name: true, baseUnit: true } } } },
        } } } },
      } }),
    prisma.productionScrapCase.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200,
      select: { id: true, handoffId: true, sourceType: true, sourceId: true, revision: true,
        quantity: true, unit: true, cause: true, status: true, note: true,
        reportedByUserId: true, reviewedByUserId: true, reviewNote: true, reviewedAt: true, createdAt: true,
        handoff: { select: { assignment: { select: { operatorUserId: true } } } } } }),
  ]);
  const performance = assignments.map(a => ({
    id: a.id, operatorName: a.operator.fullName, machineCode: a.machine.code, machineName: a.machine.name,
    orderNumber: a.session.workOrder.orderNumber, workDate: a.session.workDate.toISOString().slice(0, 10),
    verifiedStages: a.handoffs.length,
    ...descriptiveShiftRate({ startsAt: a.session.startsAt, endsAt: a.session.endsAt, downtimes: a.downtimes,
      outputs: a.handoffs.filter(h => h.goodQuantity !== null && h.rejectedQuantity !== null).map(h => ({
        routingStepId: h.routingStepId, unit: h.outputUnit as Unit, good: h.goodQuantity!.toString(), scrap: h.rejectedQuantity!.toString(),
      })) }),
  }));
  const sources = handoffs.flatMap(h => {
    const common = { handoffId: h.id, orderNumber: h.kit.workOrder.orderNumber,
      kitSequence: h.kit.sequence, operationName: h.routingStep.operationName,
      operatorName: h.assignment.operator.fullName, operatorId: h.assignment.operatorUserId,
      supervisorId: h.assignment.session.supervisorUserId };
    const rows = [] as Array<typeof common & { sourceId: string; sourceType: "OUTPUT" | "MATERIAL"; label: string; quantity: string; unit: string }>;
    if (h.rejectedQuantity && h.rejectedQuantity.greaterThan(0)) rows.push({ ...common,
      sourceType: "OUTPUT", sourceId: h.id, label: "ضایعات خروجی ایستگاه", quantity: h.rejectedQuantity.toString(), unit: h.outputUnit });
    for (const report of h.materialReports) for (const line of report.lines) {
      if (line.scrapQuantity.greaterThan(0)) rows.push({ ...common, sourceType: "MATERIAL", sourceId: line.id,
        label: `ضایعات ماده: ${line.kitLine.item.name}`, quantity: line.scrapQuantity.toString(), unit: line.kitLine.item.baseUnit });
    }
    return rows;
  });
  return { days, performance, sources, causeSummary: confirmedScrapBreakdown(cases.map(row => ({
    sourceType: row.sourceType, cause: row.cause, unit: row.unit as Unit, quantity: row.quantity.toString(), status: row.status,
  }))), cases: cases.map(row => ({ id: row.id, handoffId: row.handoffId, sourceId: row.sourceId, sourceType: row.sourceType,
    operatorId: row.handoff.assignment.operatorUserId, revision: row.revision, quantity: row.quantity.toString(),
    unit: row.unit, cause: row.cause, status: row.status, note: row.note,
    reportedByUserId: row.reportedByUserId, reviewedByUserId: row.reviewedByUserId, reviewNote: row.reviewNote,
    createdAt: row.createdAt.toISOString(), reviewedAt: row.reviewedAt?.toISOString() ?? null })),
    limits: { assignments: assignments.length === 120, sources: handoffs.length === 200, cases: cases.length === 200 } };
}

export async function proposeScrapCause(raw: unknown, actorId: string) {
  const input = parseScrapProposal(raw);
  return serializable(async tx => {
    const source = await loadVerifiedSource(tx, input.handoffId, input.sourceType, input.sourceId);
    let projection: { quantity: string; unit: Unit };
    try { projection = assertScrapSource({ handoffStatus: source.handoff.status, sourceStatus: source.sourceStatus,
      sourceQuantity: source.quantity, sourceUnit: source.unit, sourceType: input.sourceType,
      sourceId: input.sourceId, handoffId: input.handoffId,
      operatorId: source.handoff.assignment.operatorUserId,
      supervisorId: source.handoff.assignment.session.supervisorUserId, actorId }); }
    catch (error) { fail(error instanceof Error ? error.message : "ضایعات معتبر نیست.", 400); }
    const latest = await tx.productionScrapCase.findFirst({ where: { sourceType: input.sourceType, sourceId: input.sourceId },
      orderBy: { revision: "desc" }, select: { revision: true, status: true } });
    if (latest && latest.status !== "REJECTED") fail("برای این منبع ضایعات، پرونده باز یا تأییدشده وجود دارد.");
    const created = await tx.productionScrapCase.create({ data: {
      handoffId: input.handoffId, sourceType: input.sourceType, sourceId: input.sourceId,
      revision: (latest?.revision ?? 0) + 1, quantity: projection.quantity, unit: projection.unit,
      cause: input.cause, note: input.note, reportedByUserId: actorId,
    }, select: { id: true, revision: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actorId, action: "PRODUCTION_SCRAP_CAUSE_PROPOSED",
      entityType: "ProductionScrapCase", entityId: created.id,
      details: { handoffId: input.handoffId, sourceType: input.sourceType, sourceId: input.sourceId,
        cause: input.cause, quantity: projection.quantity, unit: projection.unit, revision: created.revision } } });
    return created;
  });
}

export async function reviewScrapCause(id: string, raw: unknown, actorId: string) {
  identifier(id);
  const review = parseScrapReview(raw);
  return serializable(async tx => {
    const record = await tx.productionScrapCase.findUnique({ where: { id }, select: {
      id: true, handoffId: true, sourceId: true, sourceType: true, quantity: true, unit: true,
      status: true, reportedByUserId: true, cause: true,
    } });
    if (!record) fail("پرونده ضایعات پیدا نشد.", 404);
    const source = await loadVerifiedSource(tx, record.handoffId, record.sourceType, record.sourceId);
    try {
      assertScrapReview({ currentStatus: record.status, reporterId: record.reportedByUserId,
        operatorId: source.handoff.assignment.operatorUserId, reviewerId: actorId });
      // Reject stale/fabricated evidence; verified quantity is immutable but must be checked again.
      const projected = assertScrapSource({ handoffStatus: source.handoff.status, sourceStatus: source.sourceStatus,
        sourceQuantity: source.quantity, sourceUnit: source.unit, sourceType: record.sourceType,
        sourceId: record.sourceId, handoffId: record.handoffId,
        operatorId: source.handoff.assignment.operatorUserId,
        supervisorId: source.handoff.assignment.session.supervisorUserId,
        actorId: source.handoff.assignment.operatorUserId });
      if (projected.quantity !== record.quantity.toString() || projected.unit !== record.unit) throw new Error("مقدار یا واحد پرونده با سند تأییدشده نمی‌خواند.");
    } catch (error) { fail(error instanceof Error ? error.message : "پرونده قابل بررسی نیست."); }
    const result = await tx.productionScrapCase.updateMany({ where: { id, status: "REPORTED" }, data: {
      status: review.decision, reviewNote: review.note, reviewedByUserId: actorId, reviewedAt: new Date(),
    } });
    if (result.count !== 1) fail("وضعیت پرونده تغییر کرده است؛ صفحه را تازه کنید.");
    await tx.auditLog.create({ data: { actorUserId: actorId, action: "PRODUCTION_SCRAP_CAUSE_REVIEWED",
      entityType: "ProductionScrapCase", entityId: id,
      details: { decision: review.decision, cause: record.cause, note: review.note, sourceType: record.sourceType, sourceId: record.sourceId } } });
    return { id, status: review.decision };
  });
}
