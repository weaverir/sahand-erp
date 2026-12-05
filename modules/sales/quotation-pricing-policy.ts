// Exact IRR calculations for draft quotations; no stock or order side effects.
export const QUOTE_VIEW = "sales.quotation.view";
export const QUOTE_CREATE = "sales.quotation.create";
export const QUOTE_READ_GRANTS = [QUOTE_VIEW, "sales.customer.view", "items.items.view"] as const;
export const QUOTE_LINE_LIMIT = 20; // historical document validation
export const RELEASE_QUOTE_LINE_LIMIT = 10;
export function releaseQuoteLinesValid(lines:readonly {sku:string}[]) {
  return lines.length>0&&lines.length<=RELEASE_QUOTE_LINE_LIMIT&&new Set(lines.map(l=>l.sku.trim())).size===lines.length;
}
export function validateReleaseQuoteLines(lines:readonly {sku:string}[]) {
  if(!releaseQuoteLinesValid(lines))throw new QuotationError("برای گردش تولید حداکثر ۱۰ محصول متمایز لازم است؛ ردیف تکراری یا بیش از سقف مجاز است.");
}
export class QuotationError extends Error {
  constructor(message: string, public readonly statusCode = 400) { super(message); }
}
const bad = (message: string): never => { throw new QuotationError(message); };
const scale = BigInt(10000);
const hundred = BigInt(100);
const maxAmount = BigInt("999999999999999999");
function obj(raw: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad("فرم نامعتبر است.");
  const v = raw as Record<string, unknown>;
  if (Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k))) return bad("فیلدهای فرم نامعتبر است.");
  return v;
}
function text(raw: unknown, max: number, required = true): string {
  if (typeof raw !== "string" || raw.length > max || /[\x00-\x1f\x7f]/.test(raw) || (required && !raw.trim())) return bad("متن یا کد نامعتبر است.");
  return raw.trim();
}
function decimal(raw: unknown, wholeDigits = 14): string {
  if (typeof raw !== "string" || !new RegExp(`^(0|[1-9]\\d{0,${wholeDigits-1}})(\\.\\d{1,4})?$`).test(raw)) return bad("عدد باید مثبت یا صفر و حداکثر چهار رقم اعشار باشد.");
  const [whole, fraction = ""] = raw.split(".");
  const tail = fraction.replace(/0+$/, "");
  return tail ? `${whole}.${tail}` : whole;
}
function integer(raw: unknown, digits = 14): string {
  if (typeof raw !== "string" || !new RegExp(`^(0|[1-9]\\d{0,${digits-1}})$`).test(raw)) return bad("مبلغ ریالی باید عدد صحیح نامنفی باشد.");
  return raw;
}
function fixed(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * scale + BigInt(fraction.padEnd(4, "0"));
}
function roundHalfUp(n: bigint, d: bigint) { return (n + d / BigInt(2)) / d; }
function bounded(value: bigint) {
  if (value > maxAmount) return bad("مبلغ سند بیش از سقف مجاز است.");
  return value;
}
export function parseQuotationDraft(raw: unknown) {
  const v = obj(raw, ["id", "customerCode", "notes", "vatEnabled", "lines"]);
  const id = text(v.id,36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return bad("شناسه ثبت نامعتبر است.");
  if (typeof v.vatEnabled !== "boolean") return bad("انتخاب ارزش افزوده نامعتبر است.");
  if (!Array.isArray(v.lines) || v.lines.length < 1 || v.lines.length > QUOTE_LINE_LIMIT) return bad("یک تا بیست ردیف کالا لازم است.");
  const lines = v.lines.map(rawLine => {
    const line = obj(rawLine,["sku","quantity","unitPrice","discountMode","discountValue"]);
    const quantity = decimal(line.quantity), unitPrice = integer(line.unitPrice);
    if (quantity === "0" || unitPrice === "0") return bad("تعداد و قیمت واحد باید بزرگ‌تر از صفر باشند.");
    const discountMode = line.discountMode;
    if (discountMode !== "PERCENT" && discountMode !== "AMOUNT") return bad("نوع تخفیف نامعتبر است.");
    const discountValue = discountMode === "PERCENT" ? decimal(line.discountValue,3) : integer(line.discountValue);
    if (discountMode === "PERCENT" && fixed(discountValue) > hundred * scale) return bad("تخفیف درصدی نمی‌تواند بیشتر از ۱۰۰ باشد.");
    return {sku:text(line.sku,128),quantity,unitPrice,discountMode:discountMode as "PERCENT"|"AMOUNT",discountValue};
  });
  return {id,customerCode:text(v.customerCode,128),notes:text(v.notes,2000,false),vatEnabled:v.vatEnabled,lines};
}
export type QuotationDraft = ReturnType<typeof parseQuotationDraft>;
export function validateQuoteUnit(quantity: string, unit: string) {
  if (["PIECE","BOX","ROLL","SET"].includes(unit)) {
    if (quantity.includes(".")) return bad("مقدار کالای شمارشی باید صحیح باشد.");
  } else if (!["METER","KILOGRAM","GRAM","LITER"].includes(unit)) return bad("واحد کالا پشتیبانی نمی‌شود.");
}
export function calculateQuotation(raw: unknown) {
  const draft = parseQuotationDraft(raw);
  let grossTotal = BigInt(0), discountTotal = BigInt(0), netTotal = BigInt(0);
  const lines = draft.lines.map(line => {
    const gross = bounded(roundHalfUp(fixed(line.quantity) * BigInt(line.unitPrice), scale));
    if (gross === BigInt(0)) return bad("مبلغ ردیف پس از گردکردن صفر است.");
    const discount = line.discountMode === "PERCENT" ? roundHalfUp(gross * fixed(line.discountValue), hundred * scale) : BigInt(line.discountValue);
    if (discount > gross) return bad("تخفیف مبلغی از مبلغ ردیف بیشتر است.");
    const net = gross - discount;
    grossTotal = bounded(grossTotal + gross); discountTotal = bounded(discountTotal + discount); netTotal = bounded(netTotal + net);
    return {gross:gross.toString(),discount:discount.toString(),net:net.toString()};
  });
  const vatRate = draft.vatEnabled ? 10 : 0;
  const vat = roundHalfUp(netTotal * BigInt(vatRate),hundred);
  const total = bounded(netTotal + vat);
  return {lines,grossTotal:grossTotal.toString(),discountTotal:discountTotal.toString(),netTotal:netTotal.toString(),vatRate,vatAmount:vat.toString(),total:total.toString()};
}
export function parseQuotationPage(raw: Record<string,string|string[]|undefined>) {
  if (Object.keys(raw).some(k=>k!=="page")) return bad("فیلتر نامعتبر است.");
  const page=raw.page??"1";
  if(typeof page!=="string"||!/^[1-9]\d{0,3}$/.test(page)) return bad("شماره صفحه نامعتبر است.");
  return Number(page);
}
// Do not display invented totals when snapshot is missing or malformed.
export function quoteSummary(raw: unknown) {
  if (!raw || typeof raw!=="object" || Array.isArray(raw)) return null;
  const row=raw as Record<string,unknown>;
  const v=row.pricing;
  if (row.version!==1 || !v || typeof v!=="object" || Array.isArray(v)) return null;
  const p=v as Record<string,unknown>;
  const vals=[p.grossTotal,p.discountTotal,p.netTotal,p.vatAmount,p.total];
  if (!vals.every(x=>typeof x==="string"&&/^(0|[1-9]\d{0,17})$/.test(x)) || (p.vatRate!==0&&p.vatRate!==10)) return null;
  const [gross,discount,net,vat,total]=vals as string[];
  if(BigInt(gross)-BigInt(discount)!==BigInt(net)||roundHalfUp(BigInt(net)*BigInt(p.vatRate),hundred)!==BigInt(vat)||BigInt(net)+BigInt(vat)!==BigInt(total))return null;
  return {gross,discount,net,vat,total,vatRate:p.vatRate};
}
