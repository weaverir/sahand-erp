import { identifier, limitedText, plainObject, parseQuantity, printQuantity, KIT_QR_PATTERN, type Unit } from "./execution-policy.ts";
export class ProductionQcError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) { super(message); this.name = "ProductionQcError"; this.statusCode = statusCode; }
}
function fail(message: string, status = 400): never { throw new ProductionQcError(message, status); }
export function parsePlan(raw: unknown, outputUnit: Unit) {
  const v = plainObject(raw, ["routingStepId", "required", "method", "minimumSample", "criteria", "inspectionStation"]);
  if (typeof v.required !== "boolean" || (v.method !== "FULL" && v.method !== "SAMPLE")) fail("روش یا الزام بازرسی معتبر نیست.");
  if (v.method === "FULL" && v.minimumSample != null && v.minimumSample !== "") fail("در بازرسی کامل حجم نمونه تعریف نمی‌شود.");
  return { routingStepId: identifier(v.routingStepId), required: v.required, method: v.method as "FULL" | "SAMPLE",
    minimumSample: v.method === "SAMPLE" ? printQuantity(parseQuantity(v.minimumSample, outputUnit)) : null,
    criteria: limitedText(v.criteria, 1500, true), inspectionStation: limitedText(v.inspectionStation, 100, true) };
}
export function parseInspection(raw: unknown, context: { unit: Unit; originalGood: string; originalRejected: string; method: "FULL" | "SAMPLE"; minimumSample: string | null; previousHold: boolean }) {
  const v = plainObject(raw, ["handoffId", "qrCode", "expectedRevision", "proposedGood", "proposedRejected", "inspected", "passed", "rework", "scrap", "notes"]);
  if (typeof v.qrCode !== "string" || !KIT_QR_PATTERN.test(v.qrCode)) fail("QR اصلی پک لازم است.");
  if (typeof v.expectedRevision !== "number" || !Number.isSafeInteger(v.expectedRevision) || v.expectedRevision < 0 || v.expectedRevision >= 10000) fail("نسخه بازرسی نامعتبر است.");
  const originalGood = parseQuantity(context.originalGood, context.unit);
  const originalRejected = parseQuantity(context.originalRejected, context.unit, false);
  const good = parseQuantity(v.proposedGood, context.unit), rejected = parseQuantity(v.proposedRejected, context.unit, false);
  if (good > originalGood || good + rejected !== originalGood + originalRejected) fail("تعداد کل خروجی باید حفظ شود و ضایعات قبلی قابل تبدیل به سالم نیست.");
  if (!context.previousHold && good !== originalGood) fail("پیش از بازرسی اولیه، کاهش خروجی سالم مجاز نیست.");
  const method = context.previousHold ? "FULL" as const : context.method;
  const inspected = parseQuantity(v.inspected, context.unit), passed = parseQuantity(v.passed, context.unit, false);
  const rework = parseQuantity(v.rework, context.unit, false), scrap = parseQuantity(v.scrap, context.unit, false);
  const min = method === "FULL" ? good : parseQuantity(context.minimumSample, context.unit);
  if (inspected > good || inspected < (min < good ? min : good) || (method === "FULL" && inspected !== good)) fail("حجم بازرسی با طرح مصوب مطابقت ندارد.");
  if (passed + rework + scrap !== inspected) fail("جمع سالم، تعمیر و اسقاط باید برابر مقدار بازرسی باشد.");
  return { handoffId: identifier(v.handoffId), qrCode: v.qrCode, expectedRevision: v.expectedRevision, method,
    proposedGood: printQuantity(good), proposedRejected: printQuantity(rejected), inspected: printQuantity(inspected), passed: printQuantity(passed), rework: printQuantity(rework), scrap: printQuantity(scrap), released: rework === BigInt(0) && scrap === BigInt(0), notes: limitedText(v.notes, 1500, true) };
}
export function assertQualityRelease(required: boolean, latest: { released: boolean; inspectorUserId: string; proposedGood: string; proposedRejected: string } | null, review: { goodQuantity: string; rejectedQuantity: string }, actor: string, unit: Unit) {
  if (!latest) { if (required) fail("بازرسی مستقل کیفیت هنوز ثبت نشده است.",409); return; }
  if (!latest.released) fail("پک در توقف کنترل کیفیت است؛ بازرسی مجدد لازم است.",409);
  if (latest.inspectorUserId === actor) fail("بازرس کیفیت نمی‌تواند تأیید مقدار خروجی همین پک را انجام دهد.",403);
  if (parseQuantity(latest.proposedGood,unit) !== parseQuantity(review.goodQuantity,unit) || parseQuantity(latest.proposedRejected,unit,false) !== parseQuantity(review.rejectedQuantity,unit,false)) fail("مقدار نهایی باید دقیقاً با نتیجه بازرسی کیفیت مطابقت داشته باشد.",409);
}
