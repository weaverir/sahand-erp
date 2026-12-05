export const STOCK_REQUEST_GRANTS = {
  sales: { base: "sales.sales_order.view", view: "sales.stock_production_request.view", write: "sales.stock_production_request.create" },
  production: { base: "production.work_order.view", view: "production.stock_production_request.view", write: "production.stock_production_request.review" },
} as const;
export type StockRequestDesk = keyof typeof STOCK_REQUEST_GRANTS;
export const STOCK_REQUEST_STATES = ["SUBMITTED", "APPROVED", "REJECTED"] as const;
export type StockRequestState = typeof STOCK_REQUEST_STATES[number];
export const STOCK_REQUEST_PAGE_SIZE = 25;
// The current pilot release engine handles at most 20 kits of 100 pieces.
export const STOCK_REQUEST_MAX_PIECES = 2000;
export class StockProductionRequestError extends Error {
  constructor(message: string, public readonly statusCode = 400) { super(message); this.name = "StockProductionRequestError"; }
}
function fail(message: string): never { throw new StockProductionRequestError(message); }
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
function requestId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)) return fail("شناسه درخواست معتبر نیست.");
  return value;
}
function dateOnly(value: unknown): string | null {
  if(value === "") return null;
  if(typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return fail("تاریخ موردنیاز معتبر نیست.");
  const d=new Date(`${value}T00:00:00.000Z`);
  if(!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==value) return fail("تاریخ موردنیاز معتبر نیست.");
  return value;
}
export function tehranDate(now: Date) {
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");
}
export function parseStockProductionRequest(raw: unknown) {
  const r=object(raw,["id","sku","quantity","requestedDate","reason"]);
  const rawQty=typeof r.quantity==="string"?r.quantity.trim().replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=1776?1776:1632))):"";
  if(!/^[1-9]\d{0,3}$/.test(rawQty)||Number(rawQty)>STOCK_REQUEST_MAX_PIECES) return fail("تعداد باید عدد صحیح بین ۱ تا ۲۰۰۰ باشد.");
  return {id:requestId(r.id),sku:text(r.sku,1,100),quantity:Number(rawQty),requestedDate:dateOnly(r.requestedDate),reason:text(r.reason,3,2000,true)};
}
export function parseStockRequestReview(raw: unknown) {
  const r=object(raw,["id","version","action","reason"]);
  const action=r.action;
  if(action!=="APPROVED"&&action!=="REJECTED") return fail("تصمیم معتبر نیست.");
  if(typeof r.version!=="string"||!/^[1-9]\d{0,8}$/.test(r.version)) return fail("نسخه درخواست معتبر نیست.");
  return {id:requestId(r.id),version:Number(r.version),action,reason:text(r.reason,3,1000,true)} as const;
}
export function assertStockRequestReview(status: StockRequestState, version: number, creator: string, actor: string, command: ReturnType<typeof parseStockRequestReview>) {
  if(creator===actor) throw new StockProductionRequestError("ثبت‌کننده نمی‌تواند درخواست خود را تأیید یا رد کند.",403);
  if(status!=="SUBMITTED"||version!==command.version) throw new StockProductionRequestError("وضعیت درخواست تغییر کرده است؛ صفحه را تازه کنید.",409);
}
export function parseStockRequestQuery(raw: Record<string, unknown>) {
  if(Object.keys(raw).some(k=>k!=="status"&&k!=="page")) return fail("فیلتر نامعتبر است.");
  const status=raw.status??"ALL",page=raw.page??"1";
  if(typeof status!=="string"||(status!=="ALL"&&!STOCK_REQUEST_STATES.includes(status as StockRequestState))) return fail("وضعیت نامعتبر است.");
  if(typeof page!=="string"||!/^[1-9]\d{0,3}$/.test(page)) return fail("صفحه نامعتبر است.");
  return {status:status as StockRequestState|"ALL",page:Number(page)};
}

// Separate business decision from the demand review. No automatic role grant.
export const STOCK_RELEASE_GRANTS = [STOCK_REQUEST_GRANTS.production.base, STOCK_REQUEST_GRANTS.production.view, "items.items.view", "warehouse.stock.view", "production.work_order.create", "production.stock_production_request.approve"] as const;
export function parseStockReleaseId(value: unknown) { return requestId(value); }
export function parseStockRelease(raw: unknown, now = new Date()) {
  const keys=["id","version","locationId","receiverId","start","end","note"];
  const r=object(raw,raw&&typeof raw==="object"&&Object.hasOwn(raw,"mode")?[...keys,"mode"]:keys);
  if(r.mode!==undefined&&r.mode!=="FULL"&&r.mode!=="RESERVE_AVAILABLE")return fail("نوع رزرو معتبر نیست.");
  const identity=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v)?v:fail("شناسه انبار یا تحویل‌گیرنده معتبر نیست.");
  if(typeof r.version!=="string"||!/^[1-9]\d{0,8}$/.test(r.version))return fail("نسخه درخواست معتبر نیست.");
  const start=dateOnly(r.start),end=dateOnly(r.end);
  if(!start||!end||start<tehranDate(now)||start>end)return fail("بازه پیشنهادی ساخت معتبر نیست.");
  return {id:requestId(r.id),version:Number(r.version),locationId:identity(r.locationId),receiverId:identity(r.receiverId),start,end,note:text(r.note,3,1000,true),mode:r.mode==="RESERVE_AVAILABLE"?"RESERVE_AVAILABLE" as const:"FULL" as const};
}
