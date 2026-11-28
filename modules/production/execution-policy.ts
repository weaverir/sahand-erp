/** Pure production-execution business invariants. No DB or stock mutations here. */
export const ID = /^[a-zA-Z0-9_-]{5,128}$/;
export const MACHINE_CODE = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;
export const QR_PATTERN = /^(?:STN|KIT)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const KIT_QR_PATTERN = /^KIT-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UNIT_TYPES = ["PIECE", "METER", "KILOGRAM", "GRAM", "LITER", "BOX", "ROLL", "SET"] as const;
export type Unit = (typeof UNIT_TYPES)[number];
const COUNTED = new Set<Unit>(["PIECE", "BOX", "ROLL", "SET"]);
const MONEY_RE = /^(0|[1-9][0-9]{0,12})(?:\.([0-9]{1,4}))?$/;
const SCALE = BigInt(10000);

export function parseQuantity(value: unknown, unit: Unit, positive = true): bigint {
  if (typeof value !== "string") throw new Error("مقدار باید به‌صورت متن عددی ارسال شود.");
  const found = MONEY_RE.exec(value);
  if (!found) throw new Error("مقدار اعشاری معتبر نیست.");
  const amount = BigInt(found[1]) * SCALE + BigInt((found[2] ?? "").padEnd(4, "0"));
  if ((positive && amount <= BigInt(0)) || (!positive && amount < BigInt(0))) throw new Error("مقدار باید مثبت باشد.");
  if (COUNTED.has(unit) && amount % SCALE !== BigInt(0)) throw new Error("مقدار شمارشی نمی‌تواند اعشاری باشد.");
  return amount;
}
export function printQuantity(value: bigint): string {
  const dec = String(value % SCALE).padStart(4, "0").replace(/0+$/, "");
  return String(value / SCALE) + (dec ? "." + dec : "");
}
export function plainObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("بدنه درخواست نامعتبر است.");
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).some(key => !keys.includes(key))) throw new Error("فیلد ناشناس مجاز نیست.");
  return obj;
}
export function identifier(value: unknown): string {
  if (typeof value !== "string" || !ID.test(value)) throw new Error("شناسه نامعتبر است.");
  return value;
}
export function limitedText(value: unknown, max: number, required = false): string {
  if (value === undefined || value === null) {
    if (required) throw new Error("واردکردن متن الزامی است.");
    return "";
  }
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) throw new Error("متن بیش از اندازه یا خالی است.");
  return value.trim();
}
export function unit(value: unknown): Unit {
  if (typeof value !== "string" || !UNIT_TYPES.includes(value as Unit)) throw new Error("واحد نامعتبر است.");
  return value as Unit;
}
export function instant(value: unknown): Date {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error("زمان باید ISO دارای منطقه زمانی باشد.");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("زمان معتبر نیست.");
  return date;
}
export function parseMachine(value: unknown) {
  const v = plainObject(value, ["code", "name", "workCenterCode", "description"]);
  const code = limitedText(v.code, 40, true).toUpperCase();
  const workCenterCode = limitedText(v.workCenterCode, 40, true).toUpperCase();
  if (!MACHINE_CODE.test(code) || !MACHINE_CODE.test(workCenterCode)) throw new Error("کد دستگاه یا مرکز کاری نامعتبر است.");
  return { code, name: limitedText(v.name, 140, true), workCenterCode, description: limitedText(v.description, 500) || null };
}
export function parseSession(value: unknown) {
  const v = plainObject(value, ["workOrderId", "workShiftId", "workDate", "supervisorUserId", "startsAt", "endsAt"]);
  const date = limitedText(v.workDate, 10, true);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (!Number.isFinite(new Date(date + "T00:00:00Z").getTime()) || new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date)) throw new Error("تاریخ شیفت معتبر نیست.");
  const startsAt = instant(v.startsAt), endsAt = instant(v.endsAt);
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60000;
  if (minutes < 15 || minutes > 960) throw new Error("طول شیفت باید بین ۱۵ دقیقه و ۱۶ ساعت باشد.");
  return { workOrderId: identifier(v.workOrderId), workShiftId: identifier(v.workShiftId), workDate: new Date(date + "T00:00:00.000Z"), supervisorUserId: identifier(v.supervisorUserId), startsAt, endsAt };
}
export function parseAssignment(value: unknown) {
  const v = plainObject(value, ["sessionId", "machineId", "operatorUserId"]);
  return { sessionId: identifier(v.sessionId), machineId: identifier(v.machineId), operatorUserId: identifier(v.operatorUserId) };
}
export const DOWNTIME_REASONS = ["MACHINE_FAILURE", "POWER_OUTAGE", "PLANNED_MAINTENANCE", "MATERIAL_SHORTAGE", "OPERATOR_RELATED", "OTHER"] as const;
export type DowntimeReason = (typeof DOWNTIME_REASONS)[number];
export function parseDowntime(value: unknown) {
  const v = plainObject(value, ["assignmentId", "reason", "startsAt", "endsAt", "notes"]);
  if (typeof v.reason !== "string" || !DOWNTIME_REASONS.includes(v.reason as DowntimeReason)) throw new Error("علت توقف معتبر نیست.");
  const startsAt = instant(v.startsAt), endsAt = instant(v.endsAt);
  if (endsAt <= startsAt) throw new Error("پایان توقف باید بعد از آغاز آن باشد.");
  return { assignmentId: identifier(v.assignmentId), reason: v.reason as DowntimeReason, startsAt, endsAt, notes: limitedText(v.notes, 500, true) };
}
export function parseHandoff(value: unknown) {
  const v = plainObject(value, ["kitId", "routingStepId", "assignmentId", "inputUnit", "inputQuantity", "outputUnit", "notes", "qrCode"]);
  const inputUnit = unit(v.inputUnit), outputUnit = unit(v.outputUnit);
  const inputQuantity = parseQuantity(v.inputQuantity, inputUnit);
  const qrCode = v.qrCode === undefined ? null : parseQrAction({ qrCode: v.qrCode });
  return { qrCode, kitId: identifier(v.kitId), routingStepId: identifier(v.routingStepId), assignmentId: identifier(v.assignmentId), inputUnit, inputQuantity: printQuantity(inputQuantity), outputUnit, notes: limitedText(v.notes, 500) || null };
}
export function parseSubmit(value: unknown, outputUnit: Unit, inputUnit: Unit, inputQuantity: string) {
  const v = plainObject(value, ["qrCode", "goodQuantity", "rejectedQuantity", "notes"]);
  if (typeof v.qrCode !== "string" || !QR_PATTERN.test(v.qrCode)) throw new Error("QR ایستگاه نامعتبر است.");
  const good = parseQuantity(v.goodQuantity, outputUnit);
  const rejected = parseQuantity(v.rejectedQuantity ?? "0", outputUnit, false);
  if (inputUnit === outputUnit && good + rejected > parseQuantity(inputQuantity, inputUnit)) throw new Error("مجموع خروجی سالم و ضایعات از ورودی بیشتر است.");
  return { qrCode: v.qrCode, goodQuantity: printQuantity(good), rejectedQuantity: printQuantity(rejected), notes: limitedText(v.notes, 500) || null };
}
/** Review uses the validated source quantities, not free-form untracked edits. */
export function parseSupervisorReview(value: unknown, outputUnit: Unit, inputUnit: Unit, inputQuantity: string, originalGood: string, originalRejected: string) {
  const v = plainObject(value, ["notes", "goodQuantity", "rejectedQuantity"]);
  const notes = limitedText(v.notes, 500);
  if ((v.goodQuantity === undefined) !== (v.rejectedQuantity === undefined)) throw new Error("برای اصلاح، هر دو مقدار سالم و ضایعات را وارد کنید.");
  const changed = v.goodQuantity !== undefined;
  const good = changed ? parseQuantity(v.goodQuantity, outputUnit) : parseQuantity(originalGood, outputUnit);
  const rejected = changed ? parseQuantity(v.rejectedQuantity, outputUnit, false) : parseQuantity(originalRejected, outputUnit, false);
  if (inputUnit === outputUnit && good + rejected > parseQuantity(inputQuantity, inputUnit)) throw new Error("مجموع خروجی سالم و ضایعات از ورودی بیشتر است.");
  const corrected = printQuantity(good) !== printQuantity(parseQuantity(originalGood, outputUnit)) || printQuantity(rejected) !== printQuantity(parseQuantity(originalRejected, outputUnit, false));
  if (corrected && !notes) throw new Error("علت اصلاح مقدار خروجی باید ثبت شود.");
  return { goodQuantity: printQuantity(good), rejectedQuantity: printQuantity(rejected), notes, corrected };
}
export function parseQrAction(value: unknown) {
  const v = plainObject(value, ["qrCode"]);
  if (typeof v.qrCode !== "string" || !QR_PATTERN.test(v.qrCode)) throw new Error("کد QR ایستگاه معتبر نیست.");
  return v.qrCode;
}
export type DowntimeInterval = { startsAt: string | Date; endsAt: string | Date; status: string; reason: string };
const EXCLUDED = new Set(["MACHINE_FAILURE", "POWER_OUTAGE", "PLANNED_MAINTENANCE", "MATERIAL_SHORTAGE"]);
/** Only manager-confirmed nonoperator downtime is removed from a person's eligible time. Union overlapping intervals. */
export function productiveTime(start: string | Date, end: string | Date, downtimes: DowntimeInterval[]) {
  const low = new Date(start).getTime(), high = new Date(end).getTime();
  if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) throw new Error("بازه شیفت معتبر نیست.");
  const relevant = downtimes.filter(row => row.status === "CONFIRMED" && EXCLUDED.has(row.reason))
    .map(row => [Math.max(low, new Date(row.startsAt).getTime()), Math.min(high, new Date(row.endsAt).getTime())])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((a, b) => a[0] - b[0]);
  let downtime = 0, previousStart = -1, previousEnd = -1;
  for (const [a, b] of relevant) {
    if (previousStart < 0) { previousStart = a; previousEnd = b; }
    else if (a <= previousEnd) previousEnd = Math.max(previousEnd, b);
    else { downtime += previousEnd - previousStart; previousStart = a; previousEnd = b; }
  }
  if (previousStart >= 0) downtime += previousEnd - previousStart;
  return { scheduledMinutes: (high - low) / 60000, excludedMachineMinutes: downtime / 60000, eligibleMinutes: (high - low - downtime) / 60000 };
}
