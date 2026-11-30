export const CUSTOMER_VIEW = "sales.customer.view";
export const CUSTOMER_PAGE_SIZE = 25;
export type CustomerStatus = "ALL" | "ACTIVE" | "INACTIVE";
export type CustomerDirectoryQuery = { q: string; status: CustomerStatus; page: number };
export class CustomerDirectoryError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}
export function parseCustomerDirectoryQuery(raw: Record<string, string | string[] | undefined>): CustomerDirectoryQuery {
  const invalid = (): never => { throw new CustomerDirectoryError("پارامترهای جست‌وجو نامعتبر است."); };
  if (Object.keys(raw).some(k => !["q", "status", "page"].includes(k))) invalid();
  const q = raw.q ?? "";
  const status = raw.status ?? "ALL";
  const page = raw.page ?? "1";
  if (typeof q !== "string" || q.length > 100 || /[\x00-\x1f\x7f]/.test(q)) return invalid();
  if (status !== "ALL" && status !== "ACTIVE" && status !== "INACTIVE") return invalid();
  if (typeof page !== "string" || !/^[1-9]\d{0,15}$/.test(page) || !Number.isSafeInteger(Number(page))) return invalid();
  return { q: q.trim(), status, page: Number(page) };
}
export function customerDirectoryHref(query: CustomerDirectoryQuery, page = query.page) {
  const p = new URLSearchParams();
  if (query.q) p.set("q", query.q);
  if (query.status !== "ALL") p.set("status", query.status);
  if (page > 1) p.set("page", String(page));
  const qs = p.toString();
  return `/sales/customers${qs ? `?${qs}` : ""}`;
}
