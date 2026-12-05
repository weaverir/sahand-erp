import { CustomerDirectoryError } from "./customer-directory-policy";
export const OPPORTUNITY_VIEW = "sales.customer_opportunity.view";
export const OPPORTUNITY_CREATE = "sales.customer_opportunity.create";
export const OPPORTUNITY_UPDATE = "sales.customer_opportunity.update";
export const OPPORTUNITY_STAGES = ["LEAD", "NEGOTIATION", "QUOTED", "DECISION", "WON", "LOST"] as const;
export type OpportunityStage = typeof OPPORTUNITY_STAGES[number];
export type OpportunityStageFilter = "ALL" | OpportunityStage;
export const stageLabels: Record<OpportunityStage, string> = { LEAD: "فرصت اولیه", NEGOTIATION: "مذاکره", QUOTED: "پیشنهاد قیمت", DECISION: "در انتظار تصمیم", WON: "موفق", LOST: "ازدست‌رفته" };
export const PAGE_SIZE = 24;
const fail = (message: string, status = 400): never => { throw new CustomerDirectoryError(message, status); };
export function isStage(v: unknown): v is OpportunityStage { return typeof v === "string" && OPPORTUNITY_STAGES.some(s => s === v); }
export function isClosed(stage: OpportunityStage) { return stage === "WON" || stage === "LOST"; }
export function parseOpportunityQuery(raw: Record<string, string | string[] | undefined>): { stage: OpportunityStageFilter; page: number; q: string } {
  const stage = raw.stage ?? "ALL", page = raw.page ?? "1", q = raw.q ?? "";
  if (Object.keys(raw).some(k => !["stage", "page", "q"].includes(k)) || (stage !== "ALL" && !isStage(stage)) || typeof page !== "string" || !/^[1-9]\d{0,6}$/.test(page) || typeof q !== "string" || q.length > 100 || /[\x00-\x1f\x7f]/.test(q)) return fail("فیلتر فرصت‌ها نامعتبر است.");
  const parsedStage: OpportunityStageFilter = stage === "ALL" ? "ALL" : isStage(stage) ? stage : fail("فیلتر فرصت‌ها نامعتبر است.");
  return { stage: parsedStage, page: Number(page), q: q.trim() };
}
export function parseOpportunity(raw: Record<string, unknown>, mode: "create" | "update") {
  const keys = ["title", "notes", "amount", "probability", "expectedOn", "stage", ...(mode === "update" ? ["version", "reason", "orderNumber"] : [])];
  if (Object.keys(raw).some(k => !keys.includes(k))) return fail("فیلد نامعتبر است.");
  function value(key: string, max: number, required = false) {
    const v = raw[key];
    if (typeof v !== "string" || v.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v) || (required && !v.trim())) return fail(`مقدار ${key} نامعتبر است.`);
    return v.trim();
  }
  const title = value("title", 200, true), notes = value("notes", 4000), amount = value("amount", 15, true), probability = value("probability", 3, true), date = value("expectedOn", 10), stage = raw.stage;
  if (!/^\d{1,15}$/.test(amount) || !/^\d{1,3}$/.test(probability) || Number(probability) > 100 || !isStage(stage)) return fail("مبلغ، احتمال یا مرحله نامعتبر است.");
  const expectedOn = date ? new Date(`${date}T00:00:00.000Z`) : null;
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !expectedOn || !Number.isFinite(expectedOn.getTime()) || expectedOn.toISOString().slice(0, 10) !== date || date < "2023-01-01" || date > "2120-12-31")) return fail("تاریخ پیش‌بینی نامعتبر است.");
  const fields = { title, notes, estimatedAmount: amount.replace(/^0+(?=\d)/, ""), probability: stage === "WON" ? 100 : stage === "LOST" ? 0 : Number(probability), expectedOn, stage };
  if (mode === "create") { if (isClosed(stage)) return fail("فرصت جدید باید باز باشد."); return { ...fields, version: null, reason: "", orderNumber: "" }; }
  const ver = value("version", 10, true), reason = value("reason", 500), orderNumber = value("orderNumber", 128);
  if (!/^[1-9]\d{0,9}$/.test(ver) || Number(ver) >= 2147483647 || (isClosed(stage) && !reason) || (orderNumber && stage !== "WON")) return fail("نسخه، دلیل یا شماره سفارش نامعتبر است.");
  return { ...fields, version: Number(ver), reason, orderNumber };
}
export function assertOpportunityChange(current: {stage: OpportunityStage; version: number}, next: {stage: OpportunityStage; version: number | null; reason: string}) {
  if (isClosed(current.stage) || current.version !== next.version) return fail("فرصت بسته شده یا هم‌زمان تغییر کرده است.", 409);
  if (current.stage !== next.stage && !next.reason) return fail("دلیل تغییر مرحله الزامی است.");
}
