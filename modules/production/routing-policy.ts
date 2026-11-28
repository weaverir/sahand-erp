/** Versioned product-routing policy; runs without Prisma or a web server. */
import { identifier, limitedText, plainObject, parseQuantity, printQuantity, unit, type Unit } from "./execution-policy.ts";

export type RoutingDraftStep = {
  sequence: number; operationCode: string; operationName: string; workCenterCode: string;
  inputUnit: Unit; outputUnit: Unit; incomingMultiplier: string | null;
  requiresQC: boolean; operatorReview: boolean; instructions: string | null;
};
export const ROUTING_CODE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
const ONE = BigInt(10000);
const UPPER_BOUND = BigInt("999999999999999999"); // Decimal(18,4) capacity in 1e-4 units

export function parseRoutingDraft(raw: unknown): { productProfileId: string; notes: string | null; steps: RoutingDraftStep[] } {
  const v = plainObject(raw, ["productProfileId", "notes", "steps"]);
  if (!Array.isArray(v.steps) || v.steps.length < 1 || v.steps.length > 30) throw new Error("مسیر باید بین ۱ تا ۳۰ ایستگاه داشته باشد.");
  const rowsLength = v.steps.length;
  const codes = new Set<string>();
  const steps: RoutingDraftStep[] = [];
  v.steps.forEach((item: unknown, index) => {
    const row = plainObject(item, ["operationCode", "operationName", "workCenterCode", "inputUnit", "outputUnit", "incomingMultiplier", "requiresQC", "operatorReview", "instructions"]);
    const operationCode = limitedText(row.operationCode, 40, true).toUpperCase();
    const workCenterCode = limitedText(row.workCenterCode, 40, true).toUpperCase();
    if (!ROUTING_CODE.test(operationCode) || !ROUTING_CODE.test(workCenterCode)) throw new Error("کد عملیات یا مرکز کاری معتبر نیست.");
    if (codes.has(operationCode)) throw new Error("کد عملیات در یک مسیر نباید تکراری باشد.");
    codes.add(operationCode);
    if (typeof row.requiresQC !== "boolean") throw new Error("نیاز به کنترل کیفیت باید مشخص باشد.");
    if (row.operatorReview !== undefined && typeof row.operatorReview !== "boolean") throw new Error("روش تأیید خروجی نامعتبر است.");
    const operatorReview = row.operatorReview === true;
    if (operatorReview && (row.requiresQC || index === rowsLength - 1)) throw new Error("ایستگاه حساس یا نهایی نیازمند تأیید مسئول شیفت است.");
    const inputUnit = unit(row.inputUnit), outputUnit = unit(row.outputUnit);
    const incomingMultiplier = row.incomingMultiplier === null || row.incomingMultiplier === undefined || row.incomingMultiplier === ""
      ? null : printQuantity(parseQuantity(row.incomingMultiplier, "METER"));
    if (index === 0 && incomingMultiplier !== null) throw new Error("اولین ایستگاه نسبت تبدیل ورودی از مرحله قبلی ندارد.");
    if (index > 0) {
      const previous = steps[index - 1];
      if (previous.outputUnit !== inputUnit && incomingMultiplier === null) throw new Error("تبدیل واحد بین ایستگاه‌ها به نسبت مصوب نیاز دارد.");
      if (previous.outputUnit === inputUnit && incomingMultiplier !== null) throw new Error("در انتقال با واحد یکسان، نسبت تبدیل باید خالی باشد.");
    }
    steps.push({
      sequence: index + 1, operationCode, operationName: limitedText(row.operationName, 140, true), workCenterCode,
      inputUnit, outputUnit, incomingMultiplier,
      requiresQC: row.requiresQC, operatorReview, instructions: limitedText(row.instructions, 500) || null,
    });
  });
  return { productProfileId: identifier(v.productProfileId), notes: limitedText(v.notes, 800) || null, steps };
}

/** Convert previously VERIFIED good output to the input of the following RoutingStep.
 * Never silently round: fractional countable units or sub-0.0001 output fail closed. */
export function exactTransfer(previousQuantity: string, previousUnit: Unit, targetUnit: Unit, multiplier: string | null): string {
  const amount = parseQuantity(previousQuantity, previousUnit);
  if (previousUnit === targetUnit) {
    if (multiplier !== null) throw new Error("برای واحد یکسان ضریب تبدیل مجاز نیست.");
    return printQuantity(amount);
  }
  if (multiplier === null) throw new Error("ضریب تبدیل واحد در مسیر این محصول تعریف نشده است.");
  const factor = parseQuantity(multiplier, "METER");
  const product = amount * factor;
  if (product % ONE !== BigInt(0)) throw new Error("تبدیل واحد به عدد دقیق چهار رقم اعشار نمی‌رسد؛ حدس یا گردکردن ممنوع است.");
  const expected = product / ONE;
  if (expected <= BigInt(0) || expected > UPPER_BOUND) throw new Error("مقدار انتقال خارج از محدوده مجاز است.");
  const result = printQuantity(expected);
  parseQuantity(result, targetUnit); // blocks fractional PIECE, BOX, ROLL and SET
  return result;
}

export function assertRoutingUnits(
  configured: { inputUnit: Unit | null; outputUnit: Unit | null },
  offered: { inputUnit: Unit; outputUnit: Unit },
) {
  if (configured.inputUnit !== null && offered.inputUnit !== configured.inputUnit) throw new Error("واحد ورودی باید دقیقاً مطابق مسیر مصوب محصول باشد.");
  if (configured.outputUnit !== null && offered.outputUnit !== configured.outputUnit) throw new Error("واحد خروجی باید دقیقاً مطابق مسیر مصوب محصول باشد.");
}
