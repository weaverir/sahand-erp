/** Stage 17: pure accountable left-over return rules. No DB access or stock postings. */
import { identifier, limitedText, parseQuantity, printQuantity, plainObject, type Unit } from "./execution-policy.ts";

export const RETURN_QR_PATTERN = /^RET-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const RETURN_REFERENCE_TYPE = "PRODUCTION_MATERIAL_RETURN";
export type ReturnKitLine = { id: string; itemId: string; batchId: string; unit: Unit; quantity: string };
export type SignedMaterialLine = { kitLineId: string; consumedQuantity: string; scrapQuantity: string; observedRemaining: string };
export type SignedStage = { sequence: number; routingStepId: string; handoffStatus: string; reports: { status: string; lines: SignedMaterialLine[] }[] };
export type ReturnLineInput = { kitLineId: string; quantity: string };

export function parseReturnRequest(raw: unknown): { kitId: string; destinationLocationId: string; note: string; lines: ReturnLineInput[] } {
  const v = plainObject(raw, ["kitId", "destinationLocationId", "note", "lines"]);
  if (!Array.isArray(v.lines) || v.lines.length === 0 || v.lines.length > 100) throw new Error("ردیف‌های برگشت نامعتبر است.");
  const lines = v.lines.map(row => {
    const r = plainObject(row, ["kitLineId", "quantity"]);
    if (typeof r.quantity !== "string") throw new Error("مقدار برگشتی باید متن عددی باشد.");
    return { kitLineId: identifier(r.kitLineId), quantity: r.quantity };
  });
  if (new Set(lines.map(row => row.kitLineId)).size !== lines.length) throw new Error("ماده برگشتی تکراری است.");
  const note=limitedText(v.note,600,true);
  if(note.length<8)throw new Error("برای برگشت توضیح حداقل هشت حرف لازم است.");
  return { kitId: identifier(v.kitId), destinationLocationId: identifier(v.destinationLocationId), note, lines };
}
export function parseReturnDecision(raw: unknown): { decision: "RECEIVED" | "REJECTED"; qrCode: string; note: string; lines: ReturnLineInput[] } {
  const v = plainObject(raw, ["decision", "qrCode", "note", "lines"]);
  if (v.decision !== "RECEIVED" && v.decision !== "REJECTED") throw new Error("نتیجه تحویل باید دریافت یا رد باشد.");
  if (typeof v.qrCode !== "string" || !RETURN_QR_PATTERN.test(v.qrCode)) throw new Error("QR برگشت نامعتبر است.");
  if (!Array.isArray(v.lines) || v.lines.length === 0 || v.lines.length > 100) throw new Error("شمارش انبار نامعتبر است.");
  const lines = v.lines.map(row => {
    const r = plainObject(row, ["kitLineId", "quantity"]);
    if (typeof r.quantity !== "string") throw new Error("مقدار مشاهده‌شده نامعتبر است.");
    return { kitLineId: identifier(r.kitLineId), quantity: r.quantity };
  });
  if (new Set(lines.map(row => row.kitLineId)).size !== lines.length) throw new Error("ماده در شمارش انبار تکراری است.");
  const note=limitedText(v.note,600,true);
  if(note.length<8)throw new Error("برای تأیید یا رد برگشت شرح شمارش الزامی است.");
  return { decision: v.decision, qrCode: v.qrCode, note, lines };
}

/** All routing steps must be completed and independently signed. All kit material lines
 * must be included in each signed report. The result is *actual verified remainder*,
 * not stock availability and not an inference from nominal BOM quantities.
 */
export function verifiedReturnable(args: { kitStatus: string; kitLines: ReturnKitLine[]; route: { sequence: number; id: string }[]; stages: SignedStage[] }) {
  if (args.kitStatus !== "ACCEPTED") throw new Error("کیت هنوز به مسئول شیفت تحویل نشده است.");
  if (!args.kitLines.length || args.kitLines.length > 100) throw new Error("ردیف‌های کیت معتبر نیست.");
  if (!args.route.length || args.route.length !== args.stages.length) throw new Error("تمام ایستگاه‌های مسیر باید تکمیل شوند.");
  const ids = new Set(args.kitLines.map(x => x.id));
  if (ids.size !== args.kitLines.length) throw new Error("ردیف تکراری کیت وجود دارد.");
  const budgets = new Map(args.kitLines.map(line => [line.id, parseQuantity(line.quantity, line.unit)]));
  const remaining = new Map(budgets);
  const stagesBySequence = new Map(args.stages.map(stage => [stage.sequence, stage]));
  if (stagesBySequence.size !== args.stages.length) throw new Error("تکرار ایستگاه در مسیر وجود دارد.");
  for (const step of args.route) {
    const stage = stagesBySequence.get(step.sequence);
    if (!stage || stage.routingStepId !== step.id || stage.handoffStatus !== "VERIFIED") throw new Error("مرحله تولید هنوز تأیید نشده یا با مسیر سفارش مغایرت دارد.");
    if (stage.reports.length !== 1 || stage.reports[0].status !== "VERIFIED") throw new Error("گزارش مصرف تمام مراحل باید مستقلاً تأیید شده باشد.");
    const report = stage.reports[0];
    if (report.lines.length !== args.kitLines.length || new Set(report.lines.map(x => x.kitLineId)).size !== ids.size) throw new Error("گزارش مواد ایستگاه ناقص یا تکراری است.");
    for (const line of report.lines) {
      const source = args.kitLines.find(x => x.id === line.kitLineId);
      if (!source) throw new Error("گزارش مواد به کیت دیگری مربوط است.");
      const before = remaining.get(line.kitLineId)!;
      const consumed = parseQuantity(line.consumedQuantity, source.unit, false);
      const scrap = parseQuantity(line.scrapQuantity, source.unit, false);
      const observed = parseQuantity(line.observedRemaining, source.unit, false);
      if (consumed + scrap > before || observed !== before - consumed - scrap) throw new Error("مانده تأییدشده ایستگاه با مصرف و ضایعات مغایرت دارد.");
      remaining.set(line.kitLineId, observed);
    }
  }
  return args.kitLines.map(line => ({ kitLineId: line.id, itemId: line.itemId, sourceBatchId: line.batchId,
    unit: line.unit, allocated: line.quantity, quantity: printQuantity(remaining.get(line.id)!) }));
}

/** Enforces a complete, *exact* return of the signed remainder: unknown deficit must
 * be reconciled in production rather than silently disappearing from accountability.
 */
export function assertExactReturn(remainder: {kitLineId:string;quantity:string;unit:Unit}[], lines: ReturnLineInput[]) {
  if (remainder.length !== lines.length) throw new Error("تمام ردیف‌های کیت باید اظهار شوند.");
  const quantities = new Map(lines.map(x => [x.kitLineId, x.quantity]));
  if (quantities.size !== lines.length) throw new Error("ماده تکراری است.");
  let anyPositive = false;
  const result = remainder.map(item => {
    const actual = quantities.get(item.kitLineId);
    if (actual === undefined) throw new Error("بخشی از کیت اظهار نشده است.");
    const parsed = parseQuantity(actual, item.unit, false);
    if (parsed !== parseQuantity(item.quantity, item.unit, false)) throw new Error("مقدار برگشت باید با مانده تأییدشده نهایی برابر باشد؛ مغایرت نیازمند رسیدگی مستقل است.");
    if (parsed > BigInt(0)) anyPositive = true;
    return { kitLineId: item.kitLineId, quantity: printQuantity(parsed) };
  });
  if (!anyPositive) throw new Error("تمام مواد مصرف شده‌اند؛ سند برگشت با مقدار صفر صادر نمی‌شود.");
  return result;
}
