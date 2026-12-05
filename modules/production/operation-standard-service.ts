import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { identifier, type Unit } from "./execution-policy";
import { asOfStandard, capacityBand, evaluateStationStandard, parseStandardDraft } from "./operation-standard-policy";

export class OperationStandardError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "OperationStandardError"; }
}
function fail(message: string, statusCode = 409): never { throw new OperationStandardError(message, statusCode); }
function hasCode(error: unknown, code: string) { return !!error && typeof error === "object" && "code" in error && error.code === code; }
const TX = { isolationLevel: "Serializable" as const, timeout: 20000 };
async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await prisma.$transaction(work, TX); }
    catch (error) {
      if (hasCode(error, "P2034") && attempt < 2) continue;
      if (hasCode(error, "P2034") || hasCode(error, "P2002")) fail("ثبت هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.");
      throw error;
    }
  }
  throw new OperationStandardError("ثبت استاندارد ناموفق بود.");
}

/** Draft only. Does not activate a rate or alter observations. */
export async function createOperationStandard(raw: unknown, actor: string) {
  let input: ReturnType<typeof parseStandardDraft>;
  try { input = parseStandardDraft(raw); }
  catch (error) { fail(error instanceof Error ? error.message : "درخواست نامعتبر است.", 400); }
  if (!input.minGoodPerHour || !input.maxGoodPerHour) fail("حداقل و حداکثر ظرفیت برای پیش‌نویس جدید الزامی است.", 400);
  return serializable(async tx => {
    const [machine, step, latest] = await Promise.all([
      tx.productionMachine.findUnique({ where: { id: input.machineId }, select: { id: true, code: true, workCenterCode: true, status: true } }),
      tx.routingStep.findUnique({ where: { id: input.routingStepId }, select: { id: true, workCenterCode: true, operationCode: true, outputUnit: true, routingVersion: { select: { status: true } } } }),
      tx.productionOperationStandard.findFirst({ where: { machineId: input.machineId, routingStepId: input.routingStepId }, orderBy: { version: "desc" }, select: { version: true } }),
    ]);
    if (!machine || machine.status !== "ACTIVE") fail("دستگاه فعال و معتبر انتخاب نشده است.");
    if (!step || step.routingVersion.status !== "APPROVED" || (step.workCenterCode !== null && step.workCenterCode !== machine.workCenterCode)) fail("عملیات با مرکز کاری دستگاه مطابقت ندارد.");
    if (step.outputUnit !== input.outputUnit) fail("واحد نرخ باید با واحد خروجی مصوب عملیات یکسان باشد.");
    if (latest && latest.version >= 100000) fail("نسخه‌های این استاندارد به سقف رسیده‌اند.");
    const created = await tx.productionOperationStandard.create({ data: {
      ...input, version: (latest?.version ?? 0) + 1, createdByUserId: actor,
    }, select: { id: true, version: true, status: true } });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_STANDARD_DRAFTED",
      entityType: "ProductionOperationStandard", entityId: created.id,
      details: { machineId: input.machineId, routingStepId: input.routingStepId, version: created.version, rate: input.goodPerHour, minGoodPerHour: input.minGoodPerHour!, maxGoodPerHour: input.maxGoodPerHour!, unit: input.outputUnit } } });
    return created;
  });
}

/** Independent approval; only server time is used. All previous versions are retained. */
export async function approveOperationStandard(id: string, actor: string) {
  try { identifier(id); } catch { fail("شناسه استاندارد معتبر نیست.", 400); }
  return serializable(async tx => {
    const record = await tx.productionOperationStandard.findUnique({ where: { id }, select: {
      id: true, machineId: true, routingStepId: true, version: true, status: true, createdByUserId: true,
      machine: { select: { status: true, workCenterCode: true } }, routingStep: { select: { workCenterCode: true, routingVersion: { select: { status: true } } } },
    } });
    if (!record) fail("استاندارد پیدا نشد.", 404);
    if (record.status !== "DRAFT") fail("این استاندارد قبلاً تعیین تکلیف شده است.");
    if (record.createdByUserId === actor) fail("ثبت‌کننده نمی‌تواند استاندارد خودش را تأیید کند.", 403);
    if (record.machine.status !== "ACTIVE" || record.routingStep.routingVersion.status !== "APPROVED" || (record.routingStep.workCenterCode && record.routingStep.workCenterCode !== record.machine.workCenterCode)) fail("دستگاه یا عملیات دیگر معتبر نیست.");
    const latestActive = await tx.productionOperationStandard.findFirst({ where: {
      machineId: record.machineId, routingStepId: record.routingStepId, status: "ACTIVE",
    }, select: { id: true, version: true } });
    if (latestActive && latestActive.version >= record.version) fail("نسخه قدیمی را نمی‌توان پس از نسخه جدید فعال کرد.");
    // Use one server-assigned effective instant. Never backdate historical observations.
    const activatedAt = new Date();
    if (latestActive) {
      const retired = await tx.productionOperationStandard.updateMany({ where: { id: latestActive.id, status: "ACTIVE" }, data: { status: "RETIRED" } });
      if (retired.count !== 1) fail("نسخه فعال به‌طور هم‌زمان تغییر کرده است.");
    }
    const changed = await tx.productionOperationStandard.updateMany({ where: { id, status: "DRAFT" }, data: {
      status: "ACTIVE", approvedByUserId: actor, activatedAt,
    } });
    if (changed.count !== 1) fail("پیش‌نویس به‌طور هم‌زمان تغییر کرده است.");
    await tx.auditLog.create({ data: { actorUserId: actor, action: "PRODUCTION_STANDARD_ACTIVATED",
      entityType: "ProductionOperationStandard", entityId: id,
      details: { machineId: record.machineId, routingStepId: record.routingStepId, version: record.version,
        previousVersion: latestActive?.version ?? null, activatedAt: activatedAt.toISOString() } } });
    return { id, version: record.version, status: "ACTIVE" as const, activatedAt: activatedAt.toISOString() };
  });
}

/** Read-only, bounded operational dashboard. Only verified handoffs are evaluated. */
export async function getOperationStandardOverview(days = 30) {
  if (![7, 30, 90].includes(days)) fail("بازه گزارش معتبر نیست.", 400);
  const since = new Date(Date.now() - days * 86400000);
  const [machines, steps, standardList, handoffs] = await Promise.all([
    prisma.productionMachine.findMany({ where: { status: "ACTIVE" }, orderBy: { code: "asc" }, take: 200,
      select: { id: true, code: true, name: true, workCenterCode: true } }),
    prisma.routingStep.findMany({ where: { routingVersion: { status: "APPROVED" } }, orderBy: [{ operationCode: "asc" }, { sequence: "asc" }], take: 400,
      select: { id: true, operationCode: true, operationName: true, workCenterCode: true,
        outputUnit: true, routingVersion: { select: { versionNumber: true, productProfile: { select: { item: { select: { sku: true, name: true } } } } } } } }),
    prisma.productionOperationStandard.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 400,
      select: { id: true, machineId: true, routingStepId: true, version: true, status: true, outputUnit: true,
        goodPerHour: true, minGoodPerHour: true, maxGoodPerHour: true, notes: true, createdByUserId: true, approvedByUserId: true, activatedAt: true, createdAt: true,
        machine: { select: { name: true, code: true } }, routingStep: { select: { operationName: true, operationCode: true, routingVersion: { select: { productProfile: { select: { item: { select: { sku: true, name: true } } } } } } } } } }),
    prisma.productionStationHandoff.findMany({ where: { status: "VERIFIED", materialReports: { some: { status: "VERIFIED" } }, verifiedAt: { gte: since } },
      orderBy: [{ verifiedAt: "desc" }, { id: "desc" }], take: 150,
      select: { id: true, acceptedAt: true, submittedAt: true, verifiedAt: true, status: true, outputUnit: true,
        goodQuantity: true, rejectedQuantity: true,
        routingStepId: true, routingStep: { select: { operationName: true } },
        kit: { select: { sequence: true, workOrder: { select: { orderNumber: true } } } },
        assignment: { select: { machineId: true, machine: { select: { code: true, name: true } },
          operator: { select: { fullName: true } },
          session: { select: { startsAt: true, endsAt: true, workDate: true } },
          downtimes: { select: { startsAt: true, endsAt: true, reason: true, status: true } } } },
      } }),
  ]);
  const uniquePairs = [...new Map(handoffs.map(h => {
    const pair = { machineId: h.assignment.machineId, routingStepId: h.routingStepId };
    return [`${pair.machineId}:${pair.routingStepId}`, pair] as const;
  })).values()];
  // Select ALL applicable historical approved versions, independently of the limited management list.
  const standardHistory = uniquePairs.length ? await prisma.productionOperationStandard.findMany({
    where: { OR: uniquePairs, status: { in: ["ACTIVE", "RETIRED"] }, activatedAt: { not: null } },
    orderBy: [{ activatedAt: "desc" }, { id: "desc" }], take: 2001,
    select: { id: true, machineId: true, routingStepId: true, version: true, status: true,
      outputUnit: true, goodPerHour: true, minGoodPerHour: true, maxGoodPerHour: true, activatedAt: true },
  }) : [];
  const historyIsTruncated = standardHistory.length > 2000;
  const observations = handoffs.map(h => {
    const standard = !historyIsTruncated && h.acceptedAt ? asOfStandard(standardHistory, h.assignment.machineId,
      h.routingStepId, h.outputUnit, h.acceptedAt) : null;
    const calculated = evaluateStationStandard({ status: h.status, acceptedAt: h.acceptedAt, submittedAt: h.submittedAt,
      sessionStartsAt: h.assignment.session.startsAt, sessionEndsAt: h.assignment.session.endsAt,
      goodQuantity: h.goodQuantity?.toString() ?? null, scrapQuantity: h.rejectedQuantity?.toString() ?? null,
      outputUnit: h.outputUnit as Unit, downtimes: h.assignment.downtimes,
      standard: standard ? { activatedAt: standard.activatedAt!, goodPerHour: standard.goodPerHour.toString(), outputUnit: standard.outputUnit as Unit } : null });
    const minGoodPerHour = standard?.minGoodPerHour?.toString() ?? null;
    const maxGoodPerHour = standard?.maxGoodPerHour?.toString() ?? null;
    return { minGoodPerHour, maxGoodPerHour, capacityBand: capacityBand(calculated.actualGoodPerHour, minGoodPerHour, maxGoodPerHour), id: h.id, orderNumber: h.kit.workOrder.orderNumber, kitSequence: h.kit.sequence,
      machineName: h.assignment.machine.name, machineCode: h.assignment.machine.code, operatorName: h.assignment.operator.fullName,
      operationName: h.routingStep.operationName, verifiedAt: h.verifiedAt?.toISOString() ?? null,
      outputUnit: h.outputUnit, standardId: standard?.id ?? null, standardVersion: standard?.version ?? null, ...calculated };
  });
  return { days, machines, steps, standards: standardList.map(s => ({ ...s, goodPerHour: s.goodPerHour.toString(), minGoodPerHour: s.minGoodPerHour?.toString() ?? null, maxGoodPerHour: s.maxGoodPerHour?.toString() ?? null })),
    observations, limits: { machines: machines.length === 200, steps: steps.length === 400,
      standards: standardList.length === 400, observations: handoffs.length === 150, historicalStandards: historyIsTruncated },
    note: "گزارش عملیاتی و توصیفی است؛ معیار انضباطی، حقوق، رتبه‌بندی یا پاداش نیست." };
}
