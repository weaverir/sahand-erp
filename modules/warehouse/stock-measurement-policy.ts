import { formatStockDecimal, parseStockDecimal } from "./stock-availability-policy.ts";

export const MEASURABLE_UNITS = new Set(["METER", "KILOGRAM", "GRAM", "LITER"]);
export const MEASUREMENT_METHODS = new Set(["LENGTH_COUNTER", "SCALE", "FLOW_METER", "MANUAL_VERIFIED"]);
export const STOCK_MEASUREMENT_ID = /^[a-zA-Z0-9_-]{5,128}$/;
export function assertMeasurementMethodForUnit(unit:string,method:string){
  if(!MEASURABLE_UNITS.has(unit)||!MEASUREMENT_METHODS.has(method))throw new Error("واحد یا روش اندازه‌گیری نامعتبر است.");
  if(method==="MANUAL_VERIFIED")return;
  if(unit==="METER"&&method!=="LENGTH_COUNTER")throw new Error("برای متراژ از مترشمار یا روش دستی مستند استفاده کنید.");
  if(["KILOGRAM","GRAM"].includes(unit)&&method!=="SCALE")throw new Error("برای وزن از ترازو یا روش دستی مستند استفاده کنید.");
  if(unit==="LITER"&&method!=="FLOW_METER")throw new Error("برای حجم از حجم‌سنج یا روش دستی مستند استفاده کنید.");
}


export type MeasurementDraft = {
  stockBalanceId: string;
  measuredQuantity: string;
  method: "LENGTH_COUNTER" | "SCALE" | "FLOW_METER" | "MANUAL_VERIFIED";
  instrumentCode: string;
  evidenceReference: string;
  notes: string | null;
};

function object(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("ساختار ورودی نامعتبر است.");
  return raw as Record<string, unknown>;
}
export function parseMeasurementDraft(raw: unknown): MeasurementDraft {
  const data = object(raw);
  if (Object.keys(data).some(key => !["stockBalanceId", "measuredQuantity", "method", "instrumentCode", "evidenceReference", "notes"].includes(key))) throw new Error("فیلد اضافی مجاز نیست.");
  if (typeof data.stockBalanceId !== "string" || !STOCK_MEASUREMENT_ID.test(data.stockBalanceId)) throw new Error("شناسه مانده انبار نامعتبر است.");
  if (typeof data.measuredQuantity !== "string") throw new Error("مقدار واقعی باید به‌صورت رشته عددی وارد شود.");
  const measured = parseStockDecimal(data.measuredQuantity);
  if (measured <= BigInt(0)) throw new Error("مقدار اندازه‌گیری باید مثبت باشد.");
  if (typeof data.method !== "string" || !MEASUREMENT_METHODS.has(data.method)) throw new Error("روش اندازه‌گیری نامعتبر است.");
  if (typeof data.instrumentCode !== "string" || !/^[a-zA-Z0-9_\-/.]{2,64}$/.test(data.instrumentCode.trim())) throw new Error("شناسه ابزار اندازه‌گیری باید ثبت شود.");
  if (typeof data.evidenceReference !== "string" || data.evidenceReference.trim().length < 5 || data.evidenceReference.trim().length > 160) throw new Error("مرجع سند یا مدرک اندازه‌گیری ضروری است.");
  if (data.notes !== undefined && data.notes !== null && (typeof data.notes !== "string" || data.notes.length > 500)) throw new Error("توضیحات اندازه‌گیری نامعتبر است.");
  return {stockBalanceId:data.stockBalanceId, measuredQuantity:formatStockDecimal(measured), method:data.method as MeasurementDraft["method"],
    instrumentCode:data.instrumentCode.trim(), evidenceReference:data.evidenceReference.trim(), notes:typeof data.notes==="string"?data.notes.trim()||null:null};
}
export function parseMeasurementDecision(raw: unknown) {
  const data = object(raw);
  if (Object.keys(data).some(key => !["decision", "note"].includes(key)) || !["APPROVED", "REJECTED"].includes(data.decision as string)) throw new Error("تصمیم اندازه‌گیری معتبر نیست.");
  if (typeof data.note !== "string" || data.note.trim().length < 8 || data.note.trim().length > 500) throw new Error("توضیح تصمیم، حداقل ۸ و حداکثر ۵۰۰ نویسه لازم دارد.");
  return {decision:data.decision as "APPROVED"|"REJECTED", note:data.note.trim()};
}

/** Approved measured quantity can never silently create new warehouse stock. */
export function buildMeasurementPosition(measured: string, book: string) {
  const physical = parseStockDecimal(measured), ledger = parseStockDecimal(book);
  if (physical <= BigInt(0) || ledger <= BigInt(0)) throw new Error("موجودی و اندازه‌گیری باید مثبت باشند.");
  const certified = physical < ledger ? physical : ledger;
  return {verifiedRemaining:formatStockDecimal(certified), unverifiedBookQuantity:formatStockDecimal(ledger-certified), excessUnposted:formatStockDecimal(physical>ledger?physical-ledger:BigInt(0))};
}

/** The invariant survives every posted kit issue: book - certified stays constant. Any outside mutation fails closed. */
export function verifiedMeasurementRemaining(book: string, measurement: { status: string; verifiedRemaining: string | null; unverifiedBookQuantity: string | null } | null): string | null {
  if (!measurement || measurement.status !== "APPROVED" || measurement.verifiedRemaining === null || measurement.unverifiedBookQuantity === null) return null;
  const ledger = parseStockDecimal(book), verified = parseStockDecimal(measurement.verifiedRemaining), gap = parseStockDecimal(measurement.unverifiedBookQuantity);
  if (ledger !== verified + gap) return null;
  return formatStockDecimal(verified);
}
