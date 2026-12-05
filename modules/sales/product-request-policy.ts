export const REQUEST_GRANTS = {
  sales: { base: "sales.sales_order.view", view: "sales.product_request.view", write: "sales.product_request.create" },
  production: { base: "production.work_order.view", view: "production.product_request.view", write: "production.product_request.review" },
} as const;
export type RequestDesk = keyof typeof REQUEST_GRANTS;
export const REQUEST_STATES = ["SUBMITTED", "IN_REVIEW", "COMPLETED", "REJECTED"] as const;
export type RequestState = typeof REQUEST_STATES[number];
export const REQUEST_PAGE_SIZE = 25;
export class ProductRequestError extends Error {
  constructor(message: string, public readonly statusCode = 400) { super(message); this.name = "ProductRequestError"; }
}
function fail(message: string): never { throw new ProductRequestError(message); }
function object(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("اطلاعات درخواست معتبر نیست.");
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) return fail("فیلدهای درخواست معتبر نیستند.");
  return value;
}
function text(value: unknown, min: number, max: number, multiline = false): string {
  if (typeof value !== "string") return fail("متن درخواست معتبر نیست.");
  const s = value.trim();
  if (s.length < min || s.length > max || [...s].some(c => { const n=c.charCodeAt(0); return n===127 || (n<32 && !(multiline && (n===10 || n===13 || n===9))); })) return fail("طول یا محتوای متن درخواست معتبر نیست.");
  return s;
}
export function parseRequestId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) return fail("شناسه درخواست معتبر نیست.");
  return value;
}
export function parseProductRequest(raw: unknown) {
  const r = object(raw,["id","title","specification","targetSku"]);
  return { id: parseRequestId(r.id), title: text(r.title,3,150), specification: text(r.specification,5,3000,true), targetSku: text(r.targetSku,0,100) || null };
}
export function parseRequestReview(raw: unknown): { id: string; version: number; action: Exclude<RequestState,"SUBMITTED">; reason: string; resolvedSku: string|null } {
  const r=object(raw,["id","version","action","reason","resolvedSku"]);
  const action=r.action;
  if (action!=="IN_REVIEW" && action!=="COMPLETED" && action!=="REJECTED") return fail("تصمیم معتبر نیست.");
  if (typeof r.version!=="string" || !/^[1-9]\d{0,8}$/.test(r.version)) return fail("نسخه درخواست معتبر نیست.");
  const resolvedSku=text(r.resolvedSku,0,100)||null;
  if ((action==="COMPLETED")!==Boolean(resolvedSku)) return fail("کد کالای نتیجه فقط برای تکمیل درخواست الزامی است.");
  return { id:parseRequestId(r.id), version:Number(r.version), action, reason:text(r.reason,3,1000,true), resolvedSku };
}
export function checkRequestTransition(status: RequestState, currentVersion: number, command: ReturnType<typeof parseRequestReview>, creator: string, actor: string) {
  if (creator===actor) throw new ProductRequestError("ثبت‌کننده نمی‌تواند درخواست خود را بررسی کند.",403);
  if (command.version!==currentVersion || status==="COMPLETED" || status==="REJECTED" || (status==="IN_REVIEW" && command.action==="IN_REVIEW")) throw new ProductRequestError("وضعیت درخواست تغییر کرده است؛ صفحه را تازه کنید.",409);
}
export function parseProductRequestQuery(raw: Record<string, unknown>) {
  if (Object.keys(raw).some(k=>k!=="status" && k!=="page")) return fail("فیلتر نامعتبر است.");
  const status=raw.status??"ALL", page=raw.page??"1";
  if (typeof status!=="string" || (status!=="ALL" && !REQUEST_STATES.includes(status as RequestState))) return fail("وضعیت نامعتبر است.");
  if (typeof page!=="string" || !/^[1-9]\d{0,3}$/.test(page)) return fail("صفحه نامعتبر است.");
  return { status:status as RequestState|"ALL",page:Number(page) };
}
