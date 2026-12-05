import { CustomerDirectoryError } from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";

export const MAX_BULK_CUSTOMER_ASSIGNMENTS = 25;
export const BULK_ASSIGNMENT_PAGE_SIZE = 25;

export type BulkCustomerRevision = { customerId: string; revision: number };
export type BulkCustomerAssignmentInput = {
  items: BulkCustomerRevision[];
  ownerUserId: string;
  reason: string;
};
export type BulkAssignmentQuery = { q: string; page: number };

const invalid = (message = "اطلاعات تخصیص گروهی نامعتبر است."): never => {
  throw new CustomerDirectoryError(message, 400);
};

export function parseBulkCustomerAssignmentInput(raw: Record<string, unknown>): BulkCustomerAssignmentInput {
  if (Object.keys(raw).length !== 3 || Object.keys(raw).some((key) => !["items", "ownerUserId", "reason"].includes(key))) {
    return invalid();
  }
  const { items, ownerUserId, reason } = raw;
  if (typeof items !== "string" || items.length > 12000 || typeof ownerUserId !== "string" || typeof reason !== "string" || reason.length > 500 || !reason.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(reason)) {
    return invalid();
  }
  const owner = validCustomerId(ownerUserId);
  let parsed: unknown;
  try { parsed = JSON.parse(items); } catch { return invalid(); }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > MAX_BULK_CUSTOMER_ASSIGNMENTS) return invalid();

  const normalized = parsed.map((entry): BulkCustomerRevision => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return invalid();
    const record = entry as Record<string, unknown>;
    if (Object.keys(record).length !== 2 || Object.keys(record).some((key) => !["customerId", "revision"].includes(key))) return invalid();
    if (typeof record.customerId !== "string" || typeof record.revision !== "number" || !Number.isInteger(record.revision) || record.revision < 0 || record.revision >= 2147483647) return invalid();
    return { customerId: validCustomerId(record.customerId), revision: record.revision };
  }).sort((a, b) => a.customerId.localeCompare(b.customerId));

  if (new Set(normalized.map((item) => item.customerId)).size !== normalized.length) return invalid();
  return { items: normalized, ownerUserId: owner, reason: reason.trim() };
}

export function parseBulkAssignmentQuery(raw: Record<string, string | string[] | undefined>): BulkAssignmentQuery {
  if (Object.keys(raw).some((key) => !["q", "page"].includes(key))) return invalid("پارامترهای فهرست تخصیص گروهی نامعتبر است.");
  const q = raw.q ?? "";
  const page = raw.page ?? "1";
  if (typeof q !== "string" || q.length > 100 || /[\x00-\x1f\x7f]/.test(q)) return invalid("عبارت جست‌وجو نامعتبر است.");
  if (typeof page !== "string" || !/^[1-9]\d{0,15}$/.test(page) || !Number.isSafeInteger(Number(page))) return invalid("شماره صفحه نامعتبر است.");
  return { q: q.trim(), page: Number(page) };
}

export function bulkAssignmentHref(query: BulkAssignmentQuery, page = query.page) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return `/sales/customers/assignments/bulk${search ? `?${search}` : ""}`;
}
