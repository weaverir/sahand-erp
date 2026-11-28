/** Read-only production evidence aggregations. No pay, discipline, inventory or human ranking. */
import { parseQuantity, printQuantity, type Unit } from "./execution-policy.ts";

export type OperationEvidence = {
  handoffId: string; machineId: string; machineCode: string; machineName: string;
  routingStepId: string; operationName: string; outputUnit: Unit;
  standardId: string | null; good: string | null; expectedGood: string | null;
  eligibleMinutes: number | null; excludedMinutes: number | null; reason: string | null;
};
export type MaterialAllocation = {
  kitLineId: string; itemId: string; sku: string; name: string; unit: Unit; allocated: string;
};
export type MaterialUse = { kitLineId: string; consumed: string; scrap: string };
export type FinishedKitEvidence = {
  kitId: string; complete: boolean; allocations: MaterialAllocation[]; uses: MaterialUse[];
};

const GROUP = "::";
function percent(numerator: bigint, denominator: bigint): number | null {
  if (denominator <= BigInt(0)) return null;
  const basisPoints = (numerator * BigInt(10000) + denominator / BigInt(2)) / denominator;
  return basisPoints > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(basisPoints) / 100;
}

/** One machine + one routing step + one output unit. Pooled targets, never the mean of percentages. */
export function summarizeOperationEvidence(rows: readonly OperationEvidence[]) {
  const groups = new Map<string, {
    machineId: string; machineCode: string; machineName: string;
    routingStepId: string; operationName: string; outputUnit: Unit;
    observations: number; comparable: number; unscored: number;
    good: bigint; expected: bigint; eligibleMinutes: number; excludedMinutes: number;
  }>();
  const unique = new Set<string>();
  for (const row of rows) {
    if (unique.has(row.handoffId)) continue;
    unique.add(row.handoffId);
    const key = [row.machineId, row.routingStepId, row.outputUnit].join(GROUP);
    let current = groups.get(key);
    if (!current) {
      current = { machineId: row.machineId, machineCode: row.machineCode, machineName: row.machineName,
        routingStepId: row.routingStepId, operationName: row.operationName, outputUnit: row.outputUnit,
        observations: 0, comparable: 0, unscored: 0,
        good: BigInt(0), expected: BigInt(0), eligibleMinutes: 0, excludedMinutes: 0 };
      groups.set(key, current);
    }
    current.observations++;
    if (row.reason || !row.standardId || row.good === null || row.expectedGood === null ||
        row.eligibleMinutes === null || row.eligibleMinutes <= 0 || row.excludedMinutes === null) {
      current.unscored++;
      continue;
    }
    const good = parseQuantity(row.good, row.outputUnit, false);
    const expected = parseQuantity(row.expectedGood, row.outputUnit, false);
    if (expected <= BigInt(0)) { current.unscored++; continue; }
    current.comparable++;
    current.good += good;
    current.expected += expected;
    current.eligibleMinutes += row.eligibleMinutes;
    current.excludedMinutes += row.excludedMinutes;
  }
  const results = [...groups.values()].map(row => ({
    machineId: row.machineId, machineCode: row.machineCode, machineName: row.machineName,
    routingStepId: row.routingStepId, operationName: row.operationName, outputUnit: row.outputUnit,
    observations: row.observations, comparable: row.comparable, unscored: row.unscored,
    actualGood: row.comparable ? printQuantity(row.good) : null,
    expectedGood: row.comparable ? printQuantity(row.expected) : null,
    attainmentPercentage: row.comparable ? percent(row.good, row.expected) : null,
    eligibleMinutes: row.eligibleMinutes, excludedMinutes: row.excludedMinutes,
  }));
  results.sort((a, b) => a.operationName.localeCompare(b.operationName, "fa") || a.machineCode.localeCompare(b.machineCode));
  // Only machines performing the very same routing step and output unit can be shown side by side.
  const byOperation = new Map<string, typeof results>();
  for (const item of results) {
    const key = [item.routingStepId, item.outputUnit].join(GROUP);
    const group = byOperation.get(key) ?? [];
    group.push(item);
    byOperation.set(key, group);
  }
  const comparisons = [...byOperation.values()].filter(rows => rows.filter(r => r.comparable >= 3).length >= 2)
    .map(rows => ({ operationName: rows[0].operationName, routingStepId: rows[0].routingStepId,
      outputUnit: rows[0].outputUnit,
      machines: rows.filter(r => r.comparable >= 3).map(r => ({
        machineCode: r.machineCode, machineName: r.machineName, comparable: r.comparable,
        attainmentPercentage: r.attainmentPercentage,
      })) }));
  const reviewCandidates = results.filter(r => r.comparable >= 3 && r.attainmentPercentage !== null && r.attainmentPercentage < 90)
    .map(r => ({ machineCode: r.machineCode, routingStepId: r.routingStepId, operationName: r.operationName, outputUnit: r.outputUnit,
      comparable: r.comparable, attainmentPercentage: r.attainmentPercentage,
      message: "نیازمند بررسی توقف‌ها، کیفیت مواد و تنظیمات فرایند؛ نه انتساب تقصیر به اپراتور" }));
  return { groups: results, comparisons, reviewCandidates,
    totalObserved: unique.size, comparableObserved: results.reduce((sum, r) => sum + r.comparable, 0),
    unscoredObserved: results.reduce((sum, r) => sum + r.unscored, 0) };
}

/** Only finished, reconciled kits are counted; remaining material is NOT warehouse stock. */
export function summarizeFinishedKitMaterials(kits: readonly FinishedKitEvidence[]) {
  const materials = new Map<string, {
    itemId: string; sku: string; name: string; unit: Unit;
    allocated: bigint; consumed: bigint; scrap: bigint; remaining: bigint; kits: number;
  }>();
  let completed = 0, excludedIncomplete = 0, excludedInconsistent = 0;
  const kitSeen = new Set<string>();
  for (const kit of kits) {
    if (kitSeen.has(kit.kitId)) { excludedInconsistent++; continue; }
    kitSeen.add(kit.kitId);
    if (!kit.complete) { excludedIncomplete++; continue; }
    try {
      const allocations = new Map<string, MaterialAllocation>();
      const usage = new Map<string, { consumed: bigint; scrap: bigint }>();
      for (const item of kit.allocations) {
        if (allocations.has(item.kitLineId)) throw new Error("تخصیص تکراری");
        allocations.set(item.kitLineId, item);
      }
      if (allocations.size === 0) throw new Error("کیت بدون ماده");
      for (const item of kit.uses) {
        const allocation = allocations.get(item.kitLineId);
        if (!allocation) throw new Error("مصرف ماده ناشناخته");
        const consumed = parseQuantity(item.consumed, allocation.unit, false);
        const scrap = parseQuantity(item.scrap, allocation.unit, false);
        const old = usage.get(item.kitLineId) ?? { consumed: BigInt(0), scrap: BigInt(0) };
        usage.set(item.kitLineId, { consumed: old.consumed + consumed, scrap: old.scrap + scrap });
      }
      const projection: Array<{ allocation: MaterialAllocation; total: bigint; consumed: bigint; scrap: bigint }> = [];
      for (const allocation of allocations.values()) {
        if (!usage.has(allocation.kitLineId)) throw new Error("برای ماده، سند مصرف تأییدشده وجود ندارد");
        const total = parseQuantity(allocation.allocated, allocation.unit);
        const used = usage.get(allocation.kitLineId) ?? { consumed: BigInt(0), scrap: BigInt(0) };
        if (used.consumed + used.scrap > total) throw new Error("مصرف بیش از تخصیص");
        projection.push({ allocation, total, ...used });
      }
      // Commit only after the WHOLE kit passes validation; no partial totals on bad evidence.
      completed++;
      for (const entry of projection) {
        const { allocation } = entry;
        const key = [allocation.itemId, allocation.unit].join(GROUP);
        let summary = materials.get(key);
        if (!summary) {
          summary = { itemId: allocation.itemId, sku: allocation.sku, name: allocation.name, unit: allocation.unit,
            allocated: BigInt(0), consumed: BigInt(0), scrap: BigInt(0), remaining: BigInt(0), kits: 0 };
          materials.set(key, summary);
        }
        summary.allocated += entry.total;
        summary.consumed += entry.consumed;
        summary.scrap += entry.scrap;
        summary.remaining += entry.total - entry.consumed - entry.scrap;
        summary.kits++;
      }
    } catch { excludedInconsistent++; }
  }
  return { completed, excludedIncomplete, excludedInconsistent,
    rows: [...materials.values()].map(x => ({ itemId: x.itemId, sku: x.sku, name: x.name, unit: x.unit,
      allocated: printQuantity(x.allocated), consumed: printQuantity(x.consumed),
      scrap: printQuantity(x.scrap), remaining: printQuantity(x.remaining), kitLineCount: x.kits }))
      .sort((a, b) => a.sku.localeCompare(b.sku)) };
}

export function summarizeReviewedCauses(rows: readonly {
  sourceType: "OUTPUT" | "MATERIAL"; sourceId: string; cause: string;
  quantity: string; unit: Unit; status: string;
}[]) {
  const unique = new Set<string>();
  const groups = new Map<string, { sourceType: string; cause: string; unit: Unit; amount: bigint; cases: number }>();
  let duplicate = 0;
  for (const row of rows) {
    if (row.status !== "CONFIRMED") continue;
    const key = `${row.sourceType}${GROUP}${row.sourceId}`;
    if (unique.has(key)) { duplicate++; continue; }
    unique.add(key);
    const amount = parseQuantity(row.quantity, row.unit);
    const groupKey = `${row.sourceType}${GROUP}${row.cause}${GROUP}${row.unit}`;
    const group = groups.get(groupKey);
    if (group) { group.amount += amount; group.cases++; }
    else groups.set(groupKey, { sourceType: row.sourceType, cause: row.cause, unit: row.unit, amount, cases: 1 });
  }
  return { duplicateSources: duplicate, rows: [...groups.values()].map(x => ({
    sourceType: x.sourceType, cause: x.cause, unit: x.unit,
    quantity: printQuantity(x.amount), cases: x.cases,
  })).sort((a, b) => a.sourceType.localeCompare(b.sourceType) || a.cause.localeCompare(b.cause) || a.unit.localeCompare(b.unit)) };
}
