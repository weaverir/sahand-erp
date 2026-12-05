export const CUSTOMER_VIEW = "sales.customer.view";
export const CUSTOMER_PAGE_SIZE = 25;

export type CustomerStatus = "ALL" | "ACTIVE" | "INACTIVE";
export type CustomerAssignmentFilter = "ALL" | "OWN" | "SHARED" | "UNASSIGNED";
export type CustomerTypeFilter = "UNSPECIFIED" | "INDIVIDUAL" | "COMPANY";
export type CustomerScope = "ALL" | "OWN" | "ASSIGNED";
export type CustomerDirectoryQuery = {
  q: string;
  status: CustomerStatus;
  assignment: CustomerAssignmentFilter;
  page: number;
  customerType?: CustomerTypeFilter;
  categoryId?: string;
  tagId?: string;
  noPurchaseDays?: number;
};
export type CustomerPermissionGrant = {
  allowed: boolean;
  scopes: readonly string[];
};

export class CustomerDirectoryError extends Error {
  constructor(message: string, public statusCode = 400) {
    super(message);
    this.name = "CustomerDirectoryError";
  }
}

const invalid = (): never => {
  throw new CustomerDirectoryError("پارامترهای جست‌وجو نامعتبر است.");
};

export function parseCustomerDirectoryQuery(
  raw: Record<string, string | string[] | undefined>,
): CustomerDirectoryQuery {
  if (Object.keys(raw).some((key) => !["q", "status", "assignment", "page", "customerType", "categoryId", "tagId", "noPurchaseDays"].includes(key))) {
    return invalid();
  }

  const q = raw.q ?? "";
  const status = raw.status ?? "ALL";
  const assignment = raw.assignment ?? "ALL";
  const page = raw.page ?? "1";
  const customerTypeRaw = raw.customerType;
  const customerType = customerTypeRaw === "" ? undefined : customerTypeRaw;
  const categoryId = raw.categoryId;
  const tagId = raw.tagId;
  const noPurchaseDaysRaw = raw.noPurchaseDays;
  const noPurchaseDays = noPurchaseDaysRaw === "" ? undefined : noPurchaseDaysRaw;

  if (typeof q !== "string" || q.length > 100 || /[\x00-\x1f\x7f]/.test(q)) return invalid();
  if (status !== "ALL" && status !== "ACTIVE" && status !== "INACTIVE") return invalid();
  if (assignment !== "ALL" && assignment !== "OWN" && assignment !== "SHARED" && assignment !== "UNASSIGNED") return invalid();
  if (typeof page !== "string" || !/^[1-9]\d{0,15}$/.test(page) || !Number.isSafeInteger(Number(page))) return invalid();
  if (customerType !== undefined && customerType !== "UNSPECIFIED" && customerType !== "INDIVIDUAL" && customerType !== "COMPANY") return invalid();
  const safeId = (value: string | string[] | undefined) => {
    if (value === undefined || value === "") return undefined;
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return invalid();
    return value;
  };
  const safeCategoryId = safeId(categoryId);
  const safeTagId = safeId(tagId);
  let parsedNoPurchaseDays: number | undefined;
  if (noPurchaseDays !== undefined) {
    if (typeof noPurchaseDays !== "string" || !["30", "60", "90", "180", "365", "730"].includes(noPurchaseDays)) return invalid();
    parsedNoPurchaseDays = Number(noPurchaseDays);
  }

  return {
    q: q.trim(), status, assignment, page: Number(page),
    ...(customerType ? { customerType } : {}),
    ...(safeCategoryId ? { categoryId: safeCategoryId } : {}),
    ...(safeTagId ? { tagId: safeTagId } : {}),
    ...(parsedNoPurchaseDays ? { noPurchaseDays: parsedNoPurchaseDays } : {}),
  };
}

export function customerDirectoryHref(query: CustomerDirectoryQuery, page = query.page) {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (query.status !== "ALL") params.set("status", query.status);
  if (query.assignment !== "ALL") params.set("assignment", query.assignment);
  if (query.customerType) params.set("customerType", query.customerType);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.tagId) params.set("tagId", query.tagId);
  if (query.noPurchaseDays) params.set("noPurchaseDays", String(query.noPurchaseDays));
  if (page > 1) params.set("page", String(page));
  const search = params.toString();
  return `/sales/customers${search ? `?${search}` : ""}`;
}

/**
 * Keep only CRM-supported scopes. DEPARTMENT is deliberately not interpreted
 * as customer access until an explicit department ownership policy is designed.
 */
export function customerPermissionScopes(grant: CustomerPermissionGrant): CustomerScope[] {
  if (!grant.allowed) return [];
  if (grant.scopes.includes("ALL")) return ["ALL"];
  return (["OWN", "ASSIGNED"] as const).filter((scope) => grant.scopes.includes(scope));
}

/** Intersection ensures a write permission can never broaden the read permission. */
export function intersectCustomerScopes(
  left: readonly CustomerScope[],
  right: readonly CustomerScope[],
): CustomerScope[] {
  if (left.includes("ALL")) return [...right];
  if (right.includes("ALL")) return [...left];
  return left.filter((scope) => right.includes(scope));
}

export function canCreateWithinCustomerScopes(scopes: readonly CustomerScope[]) {
  return scopes.includes("ALL") || scopes.includes("OWN");
}

export function customerDirectoryCapabilities(scopes: readonly CustomerScope[]) {
  const global = scopes.includes("ALL");
  const own = global || scopes.includes("OWN");
  const shared = global || scopes.includes("ASSIGNED");
  return {
    global,
    own,
    shared,
    unassigned: global,
    canFilterAssignment: global || (own && shared),
    label: global ? "نمای سراسری" : own && shared ? "مشتریان من و اشتراکی" : own ? "مشتریان من" : shared ? "مشتریان اشتراکی" : "بدون محدوده دسترسی",
  };
}

/** Prisma CustomerWhereInput fragment for the current user's readable records. */
export function customerAccessWhere(userId: string, scopes: readonly CustomerScope[]): Record<string, unknown> | null {
  if (scopes.includes("ALL")) return null;
  const conditions: Record<string, unknown>[] = [];
  if (scopes.includes("OWN")) {
    conditions.push({ crmAssignment: { is: { ownerUserId: userId } } });
  }
  if (scopes.includes("ASSIGNED")) {
    conditions.push({ crmAssignment: { is: { shares: { some: { userId } } } } });
  }
  if (conditions.length === 0) return null;
  return conditions.length === 1 ? conditions[0] : { OR: conditions };
}

/** Additional view selected by a global user or by a user holding both OWN and ASSIGNED. */
export function customerAssignmentFilterWhere(
  userId: string,
  filter: CustomerAssignmentFilter,
): Record<string, unknown> | null {
  if (filter === "ALL") return null;
  if (filter === "OWN") return { crmAssignment: { is: { ownerUserId: userId } } };
  if (filter === "SHARED") return { crmAssignment: { is: { shares: { some: { userId } } } } };
  return {
    OR: [
      { crmAssignment: { is: null } },
      { crmAssignment: { is: { ownerUserId: null } } },
    ],
  };
}

export function customerCanUseAssignmentFilter(
  scopes: readonly CustomerScope[],
  filter: CustomerAssignmentFilter,
) {
  const capabilities = customerDirectoryCapabilities(scopes);
  if (filter === "ALL") return true;
  if (filter === "OWN") return capabilities.own;
  if (filter === "SHARED") return capabilities.shared;
  return capabilities.unassigned;
}

export function combineCustomerWhere(
  ...parts: Array<Record<string, unknown> | null | undefined>
): Record<string, unknown> {
  const defined = parts.filter((part): part is Record<string, unknown> => part !== null && part !== undefined && Object.keys(part).length > 0);
  if (defined.length === 0) return {};
  if (defined.length === 1) return defined[0];
  const merged: Record<string, unknown> = {};
  for (const part of defined) {
    for (const [key, value] of Object.entries(part)) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) return { AND: defined };
      merged[key] = value;
    }
  }
  return merged;
}
