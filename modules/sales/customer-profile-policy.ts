import { CustomerDirectoryError } from "./customer-directory-policy";
export const CUSTOMER_CREATE = "sales.customer.create";
export const CUSTOMER_UPDATE = "sales.customer.update";
export const ORDER_VIEW = "sales.sales_order.view";
export const QUOTATION_VIEW = "sales.quotation.view";
export const PROFILE_HISTORY_LIMIT = 20;
export const customerFields = ["name", "nationalId", "partyKind", "economicCode", "registrationNumber", "phone", "mobile", "email", "address", "postalCode", "description", "paymentTermsDays", "isActive"] as const;
const fail = (message: string): never => { throw new CustomerDirectoryError(message); };
export function validCustomerId(id: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return fail("شناسه مشتری نامعتبر است.");
  return id;
}
export function parseCustomerWrite(raw: Record<string, unknown>, mode: "create" | "update") {
  const keys: string[] = [...customerFields, ...(mode === "create" ? ["code"] : ["updatedAt"])];
  if (Object.keys(raw).some(k => !keys.includes(k))) return fail("فیلد نامعتبر در فرم مشتری.");
  function text(key: string, max: number, required = false) {
    const v = raw[key];
    if (typeof v !== "string" || v.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v) || (required && !v.trim())) return fail(`مقدار ${key} نامعتبر است.`);
    return v.trim();
  }
  const name = text("name", 200, true);
  const digits=(value:string)=>value.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>="۰"?1776:1632)));
  const kind=text("partyKind",20);
  if(kind!==""&&kind!=="INDIVIDUAL"&&kind!=="COMPANY")return fail("نوع مشتری نامعتبر است.");
  const partyKind: "INDIVIDUAL" | "COMPANY" | null = kind === "" ? null : kind;
  const rawNationalId=text("nationalId",40);
  const nationalId=(partyKind?digits(rawNationalId):rawNationalId)||null;
  const economicCode=digits(text("economicCode",40))||null;
  const registrationNumber=digits(text("registrationNumber",40))||null;
  if(partyKind&&(!nationalId||!(partyKind==="INDIVIDUAL"?/^\d{10}$/:/^\d{11}$/).test(nationalId)))return fail("کد ملی شخص حقیقی ۱۰ رقم و شناسه ملی شرکت ۱۱ رقم است.");
  if((economicCode&&!/^\d{1,40}$/.test(economicCode))||(registrationNumber&&!/^\d{1,40}$/.test(registrationNumber)))return fail("شماره اقتصادی و ثبت باید عددی باشند.");
  if(partyKind==="INDIVIDUAL"&&registrationNumber)return fail("شماره ثبت شرکت برای مشتری حقیقی مجاز نیست.");
  const phone = text("phone", 60) || null;
  const mobile = text("mobile", 60) || null;
  const email = text("email", 254) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("ایمیل نامعتبر است.");
  const terms = text("paymentTermsDays", 5, true);
  if (!/^\d{1,5}$/.test(terms) || Number(terms) > 36500) return fail("مهلت پرداخت باید عدد صحیح بین صفر و ۳۶۵۰۰ روز باشد.");
  if (raw.isActive !== "true" && raw.isActive !== "false") return fail("وضعیت مشتری نامعتبر است.");
  const fields = { name, nationalId, partyKind, economicCode, registrationNumber, phone, mobile, email, address: text("address", 1000) || null, postalCode: text("postalCode", 40) || null, description: text("description", 4000) || null, paymentTermsDays: Number(terms), isActive: raw.isActive === "true" };
  if (mode === "create") {
    const code = text("code", 128, true);
    if (/[\s\x00-\x1f\x7f]/.test(code)) return fail("کد مشتری نباید فاصله یا نویسه کنترلی داشته باشد.");
    return { mode: "create" as const, code, fields };
  }
  const updatedAt = text("updatedAt", 40, true);
  const stamp = new Date(updatedAt);
  if (!Number.isFinite(stamp.getTime()) || stamp.toISOString() !== updatedAt) return fail("نسخه اطلاعات مشتری نامعتبر است.");
  return { mode: "update" as const, stamp, fields };
}
export type CustomerWrite = ReturnType<typeof parseCustomerWrite>;
export function isGlobalCustomerGrant(grant: { allowed: boolean; scopes: readonly string[] }) { return grant.allowed && grant.scopes.includes("ALL"); }
export function customerProfileHref(id: string) { return `/sales/customers/${encodeURIComponent(validCustomerId(id))}`; }
