import "server-only";
import { prisma } from "@/libs/prisma";
import { getOperationStandardOverview } from "./operation-standard-service";
import {
  summarizeFinishedKitMaterials,
  summarizeOperationEvidence,
  summarizeReviewedCauses,
  type FinishedKitEvidence,
  type OperationEvidence,
} from "./production-overview-policy";
import type { Unit } from "./execution-policy";

export class ProductionOverviewError extends Error {
  constructor(message: string, public readonly statusCode = 400) {
    super(message);
    this.name = "ProductionOverviewError";
  }
}

/** Bounded, read-only overview. Samples from independent sources must not be conflated. */
export async function getProductionManagementOverview(days: number = 30) {
  if (![7, 30, 90].includes(days)) throw new ProductionOverviewError("بازه گزارش نامعتبر است.");
  const since = new Date(Date.now() - days * 86400000);
  const [rates, kits, causes] = await Promise.all([
    getOperationStandardOverview(days),
    prisma.materialIssueKit.findMany({
      where: { status: "ACCEPTED", stationHandoffs: { some: { status: "VERIFIED", verifiedAt: { gte: since } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 81,
      select: {
        id: true,
        workOrder: { select: { routingVersion: { select: { steps: { select: { id: true, sequence: true } } } } } },
        lines: { select: { id: true, quantity: true, itemId: true,
          item: { select: { sku: true, name: true, baseUnit: true } } } },
        stationHandoffs: { select: {
          status: true, sequence: true, routingStepId: true,
          materialReports: { where: { status: "VERIFIED" }, select: {
            lines: { select: { kitLineId: true, consumedQuantity: true, scrapQuantity: true } },
          } },
        } },
      },
    }),
    prisma.productionScrapCase.findMany({
      where: { status: "CONFIRMED", reviewedAt: { gte: since } },
      orderBy: [{ reviewedAt: "desc" }, { id: "desc" }], take: 501,
      select: { sourceType: true, sourceId: true, status: true, cause: true, quantity: true, unit: true },
    }),
  ]);
  // Fetch complete samples only. A capped dataset is explicitly marked, never described as company-wide.
  const materialSample = kits.slice(0, 80);
  const materialEvidence: FinishedKitEvidence[] = materialSample.map(kit => {
    const planned = kit.workOrder.routingVersion.steps;
    const complete = planned.length > 0 && kit.stationHandoffs.length === planned.length &&
      planned.every(step => kit.stationHandoffs.some(h =>
        h.routingStepId === step.id && h.sequence === step.sequence && h.status === "VERIFIED" && h.materialReports.length === 1));
    return {
      kitId: kit.id, complete,
      allocations: kit.lines.map(line => ({
        kitLineId: line.id, itemId: line.itemId, sku: line.item.sku, name: line.item.name,
        unit: line.item.baseUnit as Unit, allocated: line.quantity.toString(),
      })),
      uses: kit.stationHandoffs.flatMap(h => h.materialReports.flatMap(report => report.lines.map(line => ({
        kitLineId: line.kitLineId, consumed: line.consumedQuantity.toString(), scrap: line.scrapQuantity.toString(),
      })))),
    };
  });
  // The existing standard report exposes descriptive names, not a stable RoutingStep ID.
  // Fetch the exact identifiers for the same observations: grouping on a name is unsafe.
  const handoffIds = rates.observations.map(h => h.id);
  const identifiers = handoffIds.length ? await prisma.productionStationHandoff.findMany({
    where: { id: { in: handoffIds } },
    select: { id: true, routingStepId: true, assignment: { select: { machineId: true } } },
  }) : [];
  const byId = new Map(identifiers.map(row => [row.id, row] as const));
  const trustedEvidence: OperationEvidence[] = rates.observations.flatMap(h => {
    const match = byId.get(h.id);
    if (!match) return [];
    return [{
      handoffId: h.id, machineId: match.assignment.machineId, machineCode: h.machineCode, machineName: h.machineName,
      routingStepId: match.routingStepId, operationName: h.operationName, outputUnit: h.outputUnit as Unit,
      standardId: h.standardId, good: h.good, expectedGood: h.expectedGood,
      eligibleMinutes: h.eligibleMinutes, excludedMinutes: h.excludedMinutes, reason: h.reason,
    }];
  });
  const material = summarizeFinishedKitMaterials(materialEvidence);
  const operations = summarizeOperationEvidence(trustedEvidence);
  const causeRows = causes.slice(0, 500).map(c => ({
    sourceType: c.sourceType, sourceId: c.sourceId, status: c.status,
    cause: c.cause, quantity: c.quantity.toString(), unit: c.unit as Unit,
  }));
  const causeSummary = summarizeReviewedCauses(causeRows);
  return {
    days,
    generatedAt: new Date().toISOString(),
    operations,
    materials: material,
    causes: causeSummary,
    limits: {
      operations: rates.limits.observations,
      historicalStandards: rates.limits.historicalStandards,
      materialKits: kits.length > 80,
      causes: causes.length > 500,
      missingOperationIdentifiers: trustedEvidence.length !== rates.observations.length,
    },
    explanations: {
      operations: "فقط ایستگاه‌های دارای خروجی و گزارش مصرف تأییدشده بررسی شده‌اند؛ استاندارد معتبر در زمان آغاز کار استفاده می‌شود. مقایسه صرفاً میان ماشین‌های یک مرحله Routing و یک واحد خروجی است.",
      materials: "فقط کیت‌های تکمیل‌شده با تمام گزارش‌های تأییدشده. سهم تخصیص‌یافته شامل پرت برنامه‌ریزی‌شده BOM است؛ مانده محاسباتی به معنی موجودی آزاد انبار نیست.",
      causes: "فقط پرونده‌های علت ضایعات که در بازه انتخاب‌شده به تأیید بازبین مستقل رسیده‌اند؛ ضایعات مواد و خروجی و واحدهای مختلف با هم جمع نمی‌شوند.",
      ethics: "شاخص‌ها صرفاً جهت عیب‌یابی فرایند هستند. برای حقوق، پاداش، جریمه یا انتساب تقصیر فردی کاربرد ندارند.",
    },
  };
}
