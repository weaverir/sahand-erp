/** Pure, conservative rules for quality evidence. Not an employee rating system. */
import { identifier, limitedText, parseQuantity, printQuantity, plainObject, productiveTime, type Unit } from "./execution-policy.ts";
export const SCRAP_CAUSES = ["MACHINE_FAILURE", "RAW_MATERIAL_DEFECT", "PROCESS_ERROR", "SETUP_LOSS", "POWER_OUTAGE", "OPERATOR_ERROR", "UNDETERMINED"] as const;
export const SCRAP_SOURCES = ["OUTPUT", "MATERIAL"] as const;
export type ScrapCause = typeof SCRAP_CAUSES[number];
export type ScrapSource = typeof SCRAP_SOURCES[number];
export function parseScrapProposal(raw: unknown) {
  const obj = plainObject(raw, ["handoffId", "sourceType", "sourceId", "cause", "note"]);
  if (!SCRAP_SOURCES.includes(obj.sourceType as ScrapSource)) throw new Error("نوع منبع ضایعات نامعتبر است.");
  if (!SCRAP_CAUSES.includes(obj.cause as ScrapCause)) throw new Error("علت ضایعات نامعتبر است.");
  return { handoffId: identifier(obj.handoffId), sourceType: obj.sourceType as ScrapSource,
    sourceId: identifier(obj.sourceId), cause: obj.cause as ScrapCause, note: limitedText(obj.note, 1000, true) };
}
export function parseScrapReview(raw: unknown) {
  const obj = plainObject(raw, ["decision", "note"]);
  if (obj.decision !== "CONFIRMED" && obj.decision !== "REJECTED") throw new Error("تصمیم بازرس معتبر نیست.");
  return { decision: obj.decision as "CONFIRMED" | "REJECTED", note: limitedText(obj.note, 1000, true) };
}
export function assertScrapSource(args: { handoffStatus: string; sourceStatus: string; sourceQuantity: string;
  sourceUnit: Unit; sourceType: ScrapSource; sourceId: string; handoffId: string; operatorId: string; supervisorId: string; actorId: string }) {
  if (args.handoffStatus !== "VERIFIED" || args.sourceStatus !== "VERIFIED") throw new Error("علت فقط برای ضایعات تأییدشده ثبت می‌شود.");
  if (args.sourceType === "OUTPUT" && args.sourceId !== args.handoffId) throw new Error("شناسه خروجی با ایستگاه مطابقت ندارد.");
  if (args.actorId !== args.operatorId && args.actorId !== args.supervisorId) throw new Error("فقط اپراتور یا مسئول همان شیفت می‌تواند علت پیشنهادی را ثبت کند.");
  const quantity = parseQuantity(args.sourceQuantity, args.sourceUnit, true);
  return { quantity: printQuantity(quantity), unit: args.sourceUnit };
}
export function assertScrapReview(args: { currentStatus: string; reporterId: string; operatorId: string; reviewerId: string }) {
  if (args.currentStatus !== "REPORTED") throw new Error("پرونده ضایعات قبلاً تعیین تکلیف شده است.");
  if (args.reviewerId === args.reporterId || args.reviewerId === args.operatorId) throw new Error("بازرس باید مستقل از گزارش‌دهنده و اپراتور باشد.");
}
export type VerifiedOutput = { routingStepId: string; unit: Unit; good: string; scrap: string };
/** Never mix unlike operations/units or score an operator with absent verified output. */
export function descriptiveShiftRate(args: {
  startsAt: Date | string; endsAt: Date | string;
  downtimes: { startsAt: Date | string; endsAt: Date | string; reason: string; status: string }[];
  outputs: VerifiedOutput[];
}) {
  const time = productiveTime(args.startsAt, args.endsAt, args.downtimes);
  const groups = new Set(args.outputs.map(x => `${x.routingStepId}::${x.unit}`));
  if (!args.outputs.length || groups.size !== 1 || time.eligibleMinutes <= 0) {
    return { ...time, good: null, rejected: null, outputUnit: null, goodPerEligibleHour: null,
      yieldPercentage: null, reason: !args.outputs.length ? "خروجی تأییدشده ثبت نشده است." : groups.size !== 1 ? "عملیات یا واحدهای متفاوت قابل تجمیع نیستند." : "زمان قابل ارزیابی صفر است." };
  }
  const unit = args.outputs[0].unit;
  let good = BigInt(0), rejected = BigInt(0);
  for (const o of args.outputs) {
    good += parseQuantity(o.good, unit, false); rejected += parseQuantity(o.scrap, unit, false);
  }
  const yieldPercentage = good + rejected > BigInt(0) ? Math.round(Number(good) / Number(good + rejected) * 10000) / 100 : null;
  return { ...time, good: printQuantity(good), rejected: printQuantity(rejected), outputUnit: unit,
    goodPerEligibleHour: Math.round(Number(good) / 10000 * 60 / time.eligibleMinutes * 100) / 100,
    yieldPercentage, reason: null };
}

/** Report confirmed evidence only. Output rejects and material scrap are distinct streams. */
export function confirmedScrapBreakdown(rows: Array<{
  sourceType: ScrapSource; cause: ScrapCause; status: string; quantity: string; unit: Unit;
}>) {
  const groups = new Map<string, { sourceType: ScrapSource; cause: ScrapCause; unit: Unit; quantity: bigint; cases: number }>();
  for (const row of rows) {
    if (row.status !== "CONFIRMED") continue;
    const amount = parseQuantity(row.quantity, row.unit);
    const key = `${row.sourceType}:${row.cause}:${row.unit}`;
    const current = groups.get(key);
    if (current) { current.quantity += amount; current.cases++; }
    else groups.set(key, { sourceType: row.sourceType, cause: row.cause, unit: row.unit, quantity: amount, cases: 1 });
  }
  return [...groups.values()].map(g => ({
    sourceType: g.sourceType, cause: g.cause, unit: g.unit, quantity: printQuantity(g.quantity), cases: g.cases,
  })).sort((a, b) => a.sourceType.localeCompare(b.sourceType) || a.cause.localeCompare(b.cause) || a.unit.localeCompare(b.unit));
}
