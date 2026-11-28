/** Pure material-accountability rules. All decimals are fixed at four places. */
import { identifier, limitedText, parseQuantity, printQuantity, type Unit } from "./execution-policy.ts";

export type KitMaterialLine = { id: string; itemId: string; unit: Unit; quantity: string };
export type MaterialUseLine = { kitLineId: string; consumedQuantity: string; scrapQuantity: string; observedRemaining: string };
export type VerifiedMaterialUse = { kitLineId: string; consumedQuantity: string; scrapQuantity: string };

export function readReportInput(raw: unknown): { handoffId: string; notes: string; lines: MaterialUseLine[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("گزارش مواد معتبر نیست.");
  const obj = raw as Record<string, unknown>;
  if (Object.keys(obj).some(key => !["handoffId", "notes", "lines"].includes(key))) throw new Error("فیلد غیرمجاز در گزارش مواد.");
  const handoffId = identifier(obj.handoffId);
  const notes = limitedText(obj.notes, 600);
  if (!Array.isArray(obj.lines) || obj.lines.length === 0 || obj.lines.length > 100) throw new Error("ردیف‌های گزارش مواد معتبر نیست.");
  const lines: MaterialUseLine[] = obj.lines.map(rawLine => {
    if (!rawLine || typeof rawLine !== "object" || Array.isArray(rawLine)) throw new Error("ردیف گزارش مواد معتبر نیست.");
    const r = rawLine as Record<string, unknown>;
    if (Object.keys(r).some(key => !["kitLineId", "consumedQuantity", "scrapQuantity", "observedRemaining"].includes(key))) throw new Error("فیلد ناشناس در ردیف مواد.");
    if (typeof r.consumedQuantity !== "string" || typeof r.scrapQuantity !== "string" || typeof r.observedRemaining !== "string") throw new Error("مقدار ردیف باید متن عددی باشد.");
    return { kitLineId: identifier(r.kitLineId), consumedQuantity: r.consumedQuantity, scrapQuantity: r.scrapQuantity, observedRemaining: r.observedRemaining };
  });
  if (new Set(lines.map(x => x.kitLineId)).size !== lines.length) throw new Error("ردیف ماده تکراری است.");
  return { handoffId, notes, lines };
}

/**
 * All kit-line IDs must appear once. Consumption is cumulative across *verified*
 * station reports only; remaining is a physical observation, NOT a warehouse return.
 * A mismatch is recorded for review, never automatically posted as theft or scrap.
 */
export function reconcileMaterialReport(
  kitLines: KitMaterialLine[],
  previouslyVerified: VerifiedMaterialUse[],
  incoming: MaterialUseLine[],
) {
  if (!kitLines.length || kitLines.length !== incoming.length) throw new Error("تمام ردیف‌های کیت باید گزارش شوند.");
  if (new Set(kitLines.map(x => x.id)).size !== kitLines.length) throw new Error("شناسه مواد کیت تکراری است.");
  const lookup = new Map(kitLines.map(x => [x.id, x]));
  const used = new Map<string, bigint>();
  for (const row of previouslyVerified) {
    const kitLine = lookup.get(row.kitLineId);
    if (!kitLine) throw new Error("سابقه مصرف تأییدشده به کیت دیگری مربوط است.");
    const total = parseQuantity(row.consumedQuantity, kitLine.unit, false) + parseQuantity(row.scrapQuantity, kitLine.unit, false);
    used.set(row.kitLineId, (used.get(row.kitLineId) ?? BigInt(0)) + total);
  }
  const seen = new Set<string>();
  const details = incoming.map(row => {
    const line = lookup.get(row.kitLineId);
    if (!line || seen.has(row.kitLineId)) throw new Error("ماده گزارش‌شده متعلق به این کیت نیست یا تکراری است.");
    seen.add(row.kitLineId);
    const allocation = parseQuantity(line.quantity, line.unit);
    const prior = used.get(line.id) ?? BigInt(0);
    if (prior > allocation) throw new Error("مصرف تأییدشده قبلی از تخصیص کیت بیشتر است.");
    const before = allocation - prior;
    const consumed = parseQuantity(row.consumedQuantity, line.unit, false);
    const scrap = parseQuantity(row.scrapQuantity, line.unit, false);
    const observed = parseQuantity(row.observedRemaining, line.unit, false);
    if (consumed + scrap > before) throw new Error("مصرف و ضایعات از مانده کیت بیشتر است.");
    const expected = before - consumed - scrap;
    // More physically counted than can be accounted for is a discrepancy too.
    const difference = observed - expected;
    return {
      kitLineId: line.id, itemId: line.itemId, unit: line.unit,
      allocated: printQuantity(allocation), verifiedBefore: printQuantity(prior), availableBefore: printQuantity(before),
      consumedQuantity: printQuantity(consumed), scrapQuantity: printQuantity(scrap),
      expectedRemaining: printQuantity(expected), observedRemaining: printQuantity(observed),
      difference: printSigned(difference), balanced: difference === BigInt(0),
    };
  });
  if (seen.size !== lookup.size) throw new Error("همه مواد اولیه کیت باید شمارش شوند.");
  return { balanced: details.every(x => x.balanced), lines: details };
}
function printSigned(quantity: bigint) { return quantity < BigInt(0) ? `-${printQuantity(-quantity)}` : printQuantity(quantity); }

export function canApproveMaterialReport(args: {
  handoffStatus: string; reportStatus: string; supervisorId: string; actorId: string;
  submittedById: string; hasUnverifiedPreviousHandoff: boolean; balanced: boolean;
}) {
  if (args.handoffStatus !== "VERIFIED") throw new Error("خروجی ایستگاه باید ابتدا توسط مسئول شیفت تأیید شود.");
  if (args.reportStatus !== "SUBMITTED") throw new Error("این گزارش قبلاً تعیین تکلیف شده است.");
  if (args.supervisorId !== args.actorId || args.submittedById === args.actorId) throw new Error("فقط مسئول شیفت مستقل از گزارش‌دهنده مجاز به تأیید است.");
  if (args.hasUnverifiedPreviousHandoff) throw new Error("گزارش مواد مرحله قبلی هنوز تأیید نشده است.");
  if (!args.balanced) throw new Error("مغایرت مصرف و مانده وجود دارد؛ گزارش باید برای بررسی رد یا اصلاح شود.");
}

/** Descriptive throughput only; never a performance score or disciplinary decision. */
export function throughputSnapshot(args: {
  goodQuantities: { quantity: string; unit: Unit; routingStepId: string }[];
  eligibleMinutes: number;
}) {
  const { goodQuantities, eligibleMinutes } = args;
  if (!Number.isFinite(eligibleMinutes) || eligibleMinutes <= 0) return { totalGood: null, unit: null, piecesPerEligibleHour: null, reason: "زمان قابل ارزیابی تأییدشده موجود نیست." };
  const keys = new Set(goodQuantities.map(row => `${row.routingStepId}:${row.unit}`));
  if (!goodQuantities.length || keys.size !== 1) return { totalGood: null, unit: null, piecesPerEligibleHour: null, reason: "خروجی‌ها با یک عملیات و واحد همگن نیستند." };
  const unit = goodQuantities[0].unit;
  const sum = goodQuantities.reduce((total, row) => total + parseQuantity(row.quantity, unit, false), BigInt(0));
  const goodNumber = Number(sum) / 10000;
  return { totalGood: printQuantity(sum), unit, piecesPerEligibleHour: Math.round(goodNumber * 60 / eligibleMinutes * 100) / 100, reason: null };
}
