/** Immutable, forward-effective production standards. Pure calculation, no payroll or punitive decisions. */
import { identifier, limitedText, parseQuantity, plainObject, printQuantity, productiveTime, unit, type DowntimeInterval, type Unit } from "./execution-policy.ts";

export const RATE_PATTERN = /^(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,4})?$/;
const SCALE = BigInt(10000);
const HOUR_MS = BigInt(3600000);

export function parseRate(value: unknown): string {
  if (typeof value !== "string" || !RATE_PATTERN.test(value)) throw new Error("نرخ استاندارد باید عدد مثبت با حداکثر چهار رقم اعشار باشد.");
  const [whole, fraction = ""] = value.split(".");
  const valueScaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(4, "0"));
  if (valueScaled <= BigInt(0)) throw new Error("نرخ استاندارد باید مثبت باشد.");
  return printQuantity(valueScaled);
}

/** Capacity bounds are positive good-output rates in the same unit and productive hour. */
export function parseCapacityRange(min: unknown, standard: unknown, max: unknown) {
  const minGoodPerHour = parseRate(min);
  const goodPerHour = parseRate(standard);
  const maxGoodPerHour = parseRate(max);
  // All rates have at most 4 decimals; compare fixed-point integers.
  const scaled = (rate: string) => {
    const [whole, fraction = ""] = rate.split(".");
    return BigInt(whole) * SCALE + BigInt(fraction.padEnd(4, "0"));
  };
  if (scaled(minGoodPerHour) > scaled(goodPerHour) || scaled(goodPerHour) > scaled(maxGoodPerHour)) {
    throw new Error("ترتیب ظرفیت باید حداقل ≤ استاندارد ≤ حداکثر باشد.");
  }
  return { minGoodPerHour, goodPerHour, maxGoodPerHour };
}

export function capacityBand(actual: number | null, min: string | null, max: string | null) {
  if (actual === null || !Number.isFinite(actual) || actual < 0 || min === null || max === null) return null;
  try {
    const low = Number(parseRate(min)), high = Number(parseRate(max));
    if (low > high) return null;
    return actual < low ? "BELOW" : actual > high ? "ABOVE" : "WITHIN";
  } catch { return null; }
}

export function parseStandardDraft(value: unknown) {
  const obj = plainObject(value, ["machineId", "routingStepId", "outputUnit", "goodPerHour", "notes", "minGoodPerHour", "maxGoodPerHour"]);
  return {
    machineId: identifier(obj.machineId),
    routingStepId: identifier(obj.routingStepId),
    outputUnit: unit(obj.outputUnit),
    goodPerHour: parseRate(obj.goodPerHour),
    ...(Object.hasOwn(obj, "minGoodPerHour") || Object.hasOwn(obj, "maxGoodPerHour")
      ? parseCapacityRange(obj.minGoodPerHour, obj.goodPerHour, obj.maxGoodPerHour) : {}),
    notes: limitedText(obj.notes, 600) || null,
  };
}

export function asOfStandard<T extends {machineId: string; routingStepId: string; activatedAt: Date | string | null; status: string; outputUnit: string}>(
  standards: T[], machineId: string, routingStepId: string, unitCode: string, stationAcceptedAt: Date | string,
): T | null {
  const accepted = new Date(stationAcceptedAt).getTime();
  if (!Number.isFinite(accepted)) return null;
  const candidates = standards.filter(x => x.machineId === machineId && x.routingStepId === routingStepId &&
    (x.status === "ACTIVE" || x.status === "RETIRED") &&
    x.activatedAt !== null && new Date(x.activatedAt).getTime() <= accepted);
  // Correct even if the caller's DB query returns records in a different order.
  candidates.sort((a, b) => new Date(b.activatedAt!).getTime() - new Date(a.activatedAt!).getTime());
  return candidates[0]?.outputUnit === unitCode ? candidates[0] : null;
}

export type StandardObservation = {
  acceptedAt: Date | string | null;
  submittedAt: Date | string | null;
  sessionStartsAt: Date | string;
  sessionEndsAt: Date | string;
  outputUnit: Unit;
  goodQuantity: string | null;
  scrapQuantity: string | null;
  status: string;
  downtimes: DowntimeInterval[];
  standard: {goodPerHour: string; outputUnit: Unit; activatedAt: Date | string} | null;
};

/** A station-scoped descriptive indicator, never an employee appraisal or wage input. */
export function evaluateStationStandard(row: StandardObservation) {
  const unresolved = (reason: string) => ({ reason, good: null as string | null, rejected: null as string | null,
    actualGoodPerHour: null as number | null, standardGoodPerHour: null as string | null,
    expectedGood: null as string | null, attainmentPercentage: null as number | null,
    elapsedMinutes: null as number | null, excludedMinutes: null as number | null, eligibleMinutes: null as number | null });
  if (row.status !== "VERIFIED" || row.goodQuantity === null || row.scrapQuantity === null) return unresolved("خروجی ایستگاه تأیید نشده است.");
  if (!row.standard) return unresolved("در زمان دریافت این ایستگاه استاندارد مصوب معتبری وجود نداشته است.");
  if (row.standard.outputUnit !== row.outputUnit) return unresolved("واحد خروجی با استاندارد مطابقت ندارد.");
  const start = row.acceptedAt === null ? NaN : new Date(row.acceptedAt).getTime();
  const end = row.submittedAt === null ? NaN : new Date(row.submittedAt).getTime();
  const sessionStart = new Date(row.sessionStartsAt).getTime();
  const sessionEnd = new Date(row.sessionEndsAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || start < sessionStart || end > sessionEnd) return unresolved("بازه واقعی کار ایستگاه ثبت یا معتبر نشده است.");
  if (new Date(row.standard.activatedAt).getTime() > start) return unresolved("این استاندارد بعد از آغاز کار ایستگاه تأیید شده است.");
  const timing = productiveTime(new Date(start), new Date(end), row.downtimes);
  const eligibleMs = BigInt(Math.round(timing.eligibleMinutes * 60000));
  if (eligibleMs <= BigInt(0)) return unresolved("زمان قابل ارزیابی صفر است.");
  const good = parseQuantity(row.goodQuantity, row.outputUnit, false);
  const scrap = parseQuantity(row.scrapQuantity, row.outputUnit, false);
  // Convert a normalized decimal string to fixed-point without floating-point drift.
  const [whole, fraction = ""] = parseRate(row.standard.goodPerHour).split(".");
  const rateScaled = BigInt(whole) * SCALE + BigInt(fraction.padEnd(4, "0"));
  if (rateScaled <= BigInt(0)) return unresolved("نرخ استاندارد نامعتبر است.");
  // Expected good quantity uses only the actual station custody time, excluding verified nonoperator downtime.
  const expected = (rateScaled * eligibleMs) / HOUR_MS;
  if (expected <= BigInt(0)) return unresolved("در این بازه کوتاه مقدار هدف قابل محاسبه نیست.");
  const basisPoints = (good * BigInt(10000) + expected / BigInt(2)) / expected;
  const denominator = eligibleMs * SCALE;
  const throughputBasisPoints = (good * HOUR_MS * BigInt(100) + denominator / BigInt(2)) / denominator;
  const toNumber = (v: bigint, divisor: number) => v > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(v) / divisor;
  return { reason: null as string | null, good: printQuantity(good), rejected: printQuantity(scrap),
    actualGoodPerHour: toNumber(throughputBasisPoints, 100), standardGoodPerHour: row.standard.goodPerHour,
    expectedGood: printQuantity(expected), attainmentPercentage: toNumber(basisPoints, 100),
    elapsedMinutes: timing.scheduledMinutes, excludedMinutes: timing.excludedMachineMinutes,
    eligibleMinutes: timing.eligibleMinutes };
}
