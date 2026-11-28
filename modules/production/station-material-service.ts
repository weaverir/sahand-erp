import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { identifier, limitedText, productiveTime, parseQuantity, printQuantity } from "./execution-policy";
import {
  canApproveMaterialReport, readReportInput, reconcileMaterialReport,
  throughputSnapshot, type KitMaterialLine, type VerifiedMaterialUse, type MaterialUseLine,
} from "./station-material-policy";

export class StationMaterialError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "StationMaterialError"; }
}
const TX = { isolationLevel: "Serializable" as const, timeout: 20000 };
function fail(message: string, statusCode = 409): never { throw new StationMaterialError(message, statusCode); }
function isCode(error: unknown, code: string) { return !!error && typeof error === "object" && "code" in error && error.code === code; }
async function transact<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await prisma.$transaction(callback, TX); }
    catch (error) {
      if (isCode(error, "P2034") && attempt < 2) continue;
      if (isCode(error, "P2034")) fail("تداخل هم‌زمان؛ پس از تازه‌سازی دوباره اقدام کنید.");
      if (isCode(error, "P2002")) fail("برای این ایستگاه یک گزارش باز یا تأییدشده وجود دارد.");
      throw error;
    }
  }
  throw new StationMaterialError("تراکنش ناموفق بود.");
}
const kitLineSelect = { id: true, itemId: true, quantity: true, item: { select: { sku: true, name: true, baseUnit: true } }, batch: { select: { batchNumber: true } } } as const;
const reportLineSelect = { kitLineId: true, consumedQuantity: true, scrapQuantity: true, observedRemaining: true } as const;
function lineInput(lines: { id: string; itemId: string; quantity: { toString(): string }; item: { baseUnit: string } }[]): KitMaterialLine[] {
  return lines.map(line => ({ id: line.id, itemId: line.itemId, unit: line.item.baseUnit as KitMaterialLine["unit"], quantity: line.quantity.toString() }));
}
function verifiedInput(reports: { lines: { kitLineId: string; consumedQuantity: { toString(): string }; scrapQuantity: { toString(): string } }[] }[]): VerifiedMaterialUse[] {
  return reports.flatMap(report => report.lines.map(line => ({ kitLineId: line.kitLineId, consumedQuantity: line.consumedQuantity.toString(), scrapQuantity: line.scrapQuantity.toString() })));
}
function materialInput(lines: { kitLineId: string; consumedQuantity: { toString(): string }; scrapQuantity: { toString(): string }; observedRemaining: { toString(): string } }[]): MaterialUseLine[] {
  return lines.map(line => ({ kitLineId: line.kitLineId, consumedQuantity: line.consumedQuantity.toString(), scrapQuantity: line.scrapQuantity.toString(), observedRemaining: line.observedRemaining.toString() }));
}

export async function getStationMaterialOverview(page = 1) {
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000) fail("شماره صفحه نامعتبر است.", 400);
  const PAGE_SIZE = 60;
  const [total, handoffs] = await Promise.all([
    prisma.productionStationHandoff.count(),
    prisma.productionStationHandoff.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PAGE_SIZE, skip: (page - 1) * PAGE_SIZE,
    include: {
      kit: { select: { id: true, sequence: true, status: true, workOrder: { select: { orderNumber: true } }, lines: { select: kitLineSelect, orderBy: { lineNumber: "asc" } } } },
      routingStep: { select: { operationName: true, operationCode: true, sequence: true } },
      assignment: { select: { id: true, operatorUserId: true, operator: { select: { fullName: true } }, machine: { select: { name: true, code: true } },
        session: { select: { supervisorUserId: true, startsAt: true, endsAt: true } },
        downtimes: { select: { startsAt: true, endsAt: true, status: true, reason: true } },
      } },
      materialReports: { orderBy: { revision: "desc" }, take: 1, include: { lines: { select: reportLineSelect } } },
    },
    }),
  ]);
  const kitIds = [...new Set(handoffs.map(h => h.kitId))];
  const verifiedReports = kitIds.length ? await prisma.productionMaterialReport.findMany({
    where: { status: "VERIFIED", handoff: { kitId: { in: kitIds } } },
    select: { handoff: { select: { kitId: true, sequence: true } }, lines: { select: reportLineSelect } },
  }) : [];
  const result = handoffs.map(h => {
    const previous = verifiedReports.filter(r => r.handoff.kitId === h.kitId && r.handoff.sequence < h.sequence);
    const available = lineInput(h.kit.lines);
    const prior = verifiedInput(previous);
    const empty = available.map(line => {
      const used = prior.filter(row => row.kitLineId === line.id);
      // A zero-usage projection establishes the budget remaining before this stage.
      // The physical observation on GET is a suggested starting value, not a verified count.
      const usedAmount = used.reduce((sum, x) => sum + parseQuantity(x.consumedQuantity, line.unit, false) + parseQuantity(x.scrapQuantity, line.unit, false), BigInt(0));
      const remaining = parseQuantity(line.quantity, line.unit) - usedAmount;
      if (remaining < BigInt(0)) fail("سابقه مصرف مواد از تخصیص کیت بیشتر است.");
      return { kitLineId: line.id, consumedQuantity: "0", scrapQuantity: "0", observedRemaining: printQuantity(remaining) };
    });
    const reconciliation = reconcileMaterialReport(available, prior, empty);
    const latest = h.materialReports[0];
    const reportReconciliation = latest ? reconcileMaterialReport(available, prior, materialInput(latest.lines)) : null;
    const report = latest ? {
      balanced: reportReconciliation?.balanced ?? false,
      reconciliation: reportReconciliation?.lines.map(row => ({kitLineId: row.kitLineId, expectedRemaining: row.expectedRemaining, observedRemaining: row.observedRemaining, difference: row.difference, balanced: row.balanced})) ?? [],
      id: latest.id, revision: latest.revision, status: latest.status, notes: latest.notes, reviewNotes: latest.reviewNotes,
      reportedByUserId: latest.reportedByUserId, reviewedByUserId: latest.reviewedByUserId, createdAt: latest.createdAt.toISOString(),
      lines: materialInput(latest.lines),
    } : null;
    return {
      id: h.id, kitId: h.kitId, qrCode: h.qrCode, status: h.status, sequence: h.sequence,
      operationName: h.routingStep.operationName, routingStepId: h.routingStepId,
      kitSequence: h.kit.sequence, kitStatus: h.kit.status, orderNumber: h.kit.workOrder.orderNumber,
      operatorId: h.assignment.operatorUserId, operatorName: h.assignment.operator.fullName,
      supervisorId: h.assignment.session.supervisorUserId,
      assignmentId: h.assignmentId, machineName: h.assignment.machine.name,
      goodQuantity: h.goodQuantity?.toString() ?? null, outputUnit: h.outputUnit,
      availableLines: h.kit.lines.map(line => ({
        kitLineId: line.id, itemName: line.item.name, itemSku: line.item.sku, batchNumber: line.batch.batchNumber, unit: line.item.baseUnit,
        totalAllocated: line.quantity.toString(),
        remainingBefore: reconciliation.lines.find(row => row.kitLineId === line.id)?.availableBefore ?? "0",
      })),
      report,
      shiftTime: productiveTime(h.assignment.session.startsAt, h.assignment.session.endsAt, h.assignment.downtimes),
    };
  });
  // Complete-shift numerator is collected independently from the paged UI list.
  const assignments = [...new Set(result.map(h => h.assignmentId))];
  const confirmedStageOutputs = assignments.length ? await prisma.productionStationHandoff.findMany({
    where: { assignmentId: { in: assignments }, status: "VERIFIED", materialReports: { some: { status: "VERIFIED" } } },
    select: { assignmentId: true, routingStepId: true, outputUnit: true, goodQuantity: true },
  }) : [];
  const throughput = assignments.map(assignmentId => {
    const rows = confirmedStageOutputs.filter(h => h.assignmentId === assignmentId && h.goodQuantity);
    const example = result.find(h => h.assignmentId === assignmentId)!;
    const measure = throughputSnapshot({ eligibleMinutes: example.shiftTime.eligibleMinutes,
      goodQuantities: rows.map(h => ({ quantity: h.goodQuantity!.toString(), unit: h.outputUnit, routingStepId: h.routingStepId })) });
    return { assignmentId, operatorName: example.operatorName, machineName: example.machineName, verifiedStageCount: rows.length,
      eligibleMinutes: example.shiftTime.eligibleMinutes, excludedTechnicalMinutes: example.shiftTime.excludedMachineMinutes, ...measure };
  });
  return { handoffs: result, throughput, page, total, totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function submitStationMaterialReport(raw: unknown, actorId: string) {
  const input = readReportInput(raw);
  return transact(async tx => {
    const handoff = await tx.productionStationHandoff.findUnique({ where: { id: input.handoffId }, select: {
      status: true, sequence: true, kitId: true, acceptedByUserId: true,
      assignment: { select: { operatorUserId: true } },
      kit: { select: { status: true, lines: { select: kitLineSelect } } },
      materialReports: { orderBy: { revision: "desc" }, take: 1, select: { revision: true, status: true } },
    } });
    if (!handoff || !["SUBMITTED", "VERIFIED"].includes(handoff.status) || handoff.kit.status !== "ACCEPTED") fail("گزارش مصرف فقط پس از تکمیل کار ایستگاه و تحویل کیت معتبر ثبت می‌شود.");
    if (handoff.acceptedByUserId !== actorId || handoff.assignment.operatorUserId !== actorId) fail("فقط اپراتور تحویل‌گیرنده QR این ایستگاه می‌تواند گزارش دهد.", 403);
    const latest = handoff.materialReports[0];
    if (latest && latest.status !== "REJECTED") fail("گزارش قبلی این ایستگاه هنوز باز یا تأییدشده است.");
    const verified = await tx.productionMaterialReport.findMany({ where: {
      status: "VERIFIED", handoff: { kitId: handoff.kitId, sequence: { lt: handoff.sequence } },
    }, select: { lines: { select: reportLineSelect } } });
    const projection = reconcileMaterialReport(lineInput(handoff.kit.lines), verifiedInput(verified), input.lines);
    if ((!projection.balanced || projection.lines.some(line => line.scrapQuantity !== "0")) && !input.notes) fail("برای ضایعات یا مغایرت شمارش توضیح الزامی است.", 400);
    const report = await tx.productionMaterialReport.create({ data: {
      handoffId: input.handoffId, revision: (latest?.revision ?? 0) + 1, notes: input.notes,
      reportedByUserId: actorId,
      lines: { create: projection.lines.map(line => ({ kitLineId: line.kitLineId, consumedQuantity: line.consumedQuantity,
        scrapQuantity: line.scrapQuantity, observedRemaining: line.observedRemaining })) },
    }, select: { id: true, revision: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actorId, action: "STATION_MATERIAL_REPORT_SUBMITTED", entityType: "ProductionMaterialReport", entityId: report.id,
      details: { handoffId: input.handoffId, revision: report.revision, balanced: projection.balanced, discrepancyLines: projection.lines.filter(x => !x.balanced).map(x => x.kitLineId) } } });
    return { ...report, balanced: projection.balanced };
  });
}

export async function decideStationMaterialReport(id: string, raw: unknown, actorId: string) {
  identifier(id);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("تصمیم معتبر نیست.", 400);
  const obj = raw as Record<string, unknown>;
  if (Object.keys(obj).some(key => !["decision", "notes"].includes(key))) fail("فیلد ناشناس است.", 400);
  if (obj.decision !== "VERIFIED" && obj.decision !== "REJECTED") fail("تصمیم فقط تأیید یا رد است.", 400);
  const decision = obj.decision as "VERIFIED" | "REJECTED";
  const notes = limitedText(obj.notes, 600, decision === "REJECTED");
  return transact(async tx => {
    const report = await tx.productionMaterialReport.findUnique({ where: { id }, include: {
      lines: { select: reportLineSelect },
      handoff: { select: { kitId: true, sequence: true, status: true,
        kit: { select: { lines: { select: kitLineSelect } } },
        assignment: { select: { session: { select: { supervisorUserId: true } } } },
      } },
    } });
    if (!report || report.status !== "SUBMITTED") fail("گزارش پیدا نشد یا قبلاً تعیین تکلیف شده است.");
    if (report.handoff.assignment.session.supervisorUserId !== actorId || report.reportedByUserId === actorId) fail("فقط مسئول شیفتِ مستقل از اپراتور می‌تواند تصمیم بگیرد.", 403);
    const verified = await tx.productionMaterialReport.findMany({ where: {
      status: "VERIFIED", handoff: { kitId: report.handoff.kitId, sequence: { lt: report.handoff.sequence } },
    }, select: { handoffId: true, lines: { select: reportLineSelect } } });
    const precedingHandoffs = await tx.productionStationHandoff.findMany({ where: {
      kitId: report.handoff.kitId, sequence: { lt: report.handoff.sequence }, status: "VERIFIED",
    }, select: { id: true } });
    const reviewedPrior = new Set(verified.map(r => r.handoffId));
    const unmatchedPrevious = precedingHandoffs.some(row => !reviewedPrior.has(row.id));
    const projection = reconcileMaterialReport(lineInput(report.handoff.kit.lines), verifiedInput(verified), materialInput(report.lines));
    if (decision === "VERIFIED") {
      try { canApproveMaterialReport({ handoffStatus: report.handoff.status, reportStatus: report.status, supervisorId: report.handoff.assignment.session.supervisorUserId,
        actorId, submittedById: report.reportedByUserId, hasUnverifiedPreviousHandoff: unmatchedPrevious, balanced: projection.balanced }); }
      catch (error) { fail(error instanceof Error ? error.message : "گزارش معتبر نیست."); }
    }
    const updated = await tx.productionMaterialReport.updateMany({ where: { id, status: "SUBMITTED" }, data: { status: decision, reviewNotes: notes || null, reviewedByUserId: actorId, reviewedAt: new Date() } });
    if (updated.count !== 1) fail("این گزارش هم‌زمان تعیین تکلیف شده است.");
    await tx.auditLog.create({ data: { actorUserId: actorId, action: decision === "VERIFIED" ? "STATION_MATERIAL_VERIFIED" : "STATION_MATERIAL_REJECTED",
      entityType: "ProductionMaterialReport", entityId: id, details: { handoffId: report.handoffId, revision: report.revision, notes, balanced: projection.balanced } } });
    return { id, status: decision, balanced: projection.balanced };
  });
}
