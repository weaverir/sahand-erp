import { CustomerDirectoryError } from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";

export const CUSTOMER_CLASSIFY = "sales.customer.classify";
export const CUSTOMER_CLASSIFICATION_MANAGE = "sales.customer.classification.manage";
export const CUSTOMER_CLASSIFICATION_EVENT = "CUSTOMER_CLASSIFICATION_UPDATED";
export const CUSTOMER_CATEGORY_CREATED = "CUSTOMER_CRM_CATEGORY_CREATED";
export const CUSTOMER_CATEGORY_UPDATED = "CUSTOMER_CRM_CATEGORY_UPDATED";
export const CUSTOMER_TAG_CREATED = "CUSTOMER_CRM_TAG_CREATED";
export const CUSTOMER_TAG_UPDATED = "CUSTOMER_CRM_TAG_UPDATED";
export const MAX_CUSTOMER_TAGS = 20;

export const CUSTOMER_TYPES = ["UNSPECIFIED", "INDIVIDUAL", "COMPANY"] as const;
export type CustomerTypeValue = (typeof CUSTOMER_TYPES)[number];

export const CUSTOMER_CLASSIFICATION_COLORS = ["slate", "blue", "violet", "emerald", "amber", "rose"] as const;
export type CustomerClassificationColor = (typeof CUSTOMER_CLASSIFICATION_COLORS)[number];

export type CustomerClassificationInput = {
  revision: number;
  customerType: CustomerTypeValue;
  categoryId: string | null;
  tagIds: string[];
  reason: string;
};

export type CustomerCatalogInput = {
  name: string;
  normalizedName: string;
  description: string | null;
  colorKey: CustomerClassificationColor;
  isActive: boolean;
  updatedAt?: Date;
};

const fail = (message: string, statusCode = 400): never => {
  throw new CustomerDirectoryError(message, statusCode);
};

export function normalizeCustomerCatalogName(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fa-IR");
}

export function parseCustomerClassificationInput(raw: Record<string, unknown>): CustomerClassificationInput {
  const allowed = ["revision", "customerType", "categoryId", "tagIds", "reason"];
  if (Object.keys(raw).length !== allowed.length || Object.keys(raw).some((key) => !allowed.includes(key))) {
    return fail("فیلدهای دسته‌بندی مشتری نامعتبر است.");
  }
  const { revision, customerType, categoryId, tagIds, reason } = raw;
  if (typeof revision !== "string" || !/^(0|[1-9]\d{0,9})$/.test(revision) || Number(revision) >= 2147483647) {
    return fail("نسخه دسته‌بندی مشتری نامعتبر است.");
  }
  if (typeof customerType !== "string" || !CUSTOMER_TYPES.includes(customerType as CustomerTypeValue)) {
    return fail("نوع مشتری نامعتبر است.");
  }
  if (typeof categoryId !== "string") return fail("دسته مشتری نامعتبر است.");
  const normalizedCategoryId = categoryId === "" ? null : validCustomerId(categoryId);
  if (typeof tagIds !== "string" || tagIds.length > 5000) return fail("فهرست برچسب‌ها نامعتبر است.");
  let parsed: unknown;
  try { parsed = JSON.parse(tagIds); } catch { return fail("فهرست برچسب‌ها نامعتبر است."); }
  if (!Array.isArray(parsed) || parsed.length > MAX_CUSTOMER_TAGS || !parsed.every((id): id is string => typeof id === "string")) {
    return fail(`حداکثر ${MAX_CUSTOMER_TAGS} برچسب برای هر مشتری مجاز است.`);
  }
  const normalizedTags = parsed.map(validCustomerId).sort();
  if (new Set(normalizedTags).size !== normalizedTags.length) return fail("برچسب تکراری انتخاب شده است.");
  if (typeof reason !== "string" || reason.length > 300 || !reason.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(reason)) {
    return fail("دلیل تغییر دسته‌بندی الزامی است.");
  }
  return {
    revision: Number(revision),
    customerType: customerType as CustomerTypeValue,
    categoryId: normalizedCategoryId,
    tagIds: normalizedTags,
    reason: reason.trim(),
  };
}

export function parseCustomerCatalogInput(raw: Record<string, unknown>, mode: "create" | "update"): CustomerCatalogInput {
  const allowed = mode === "create"
    ? ["name", "description", "colorKey"]
    : ["name", "description", "colorKey", "isActive", "updatedAt"];
  if (Object.keys(raw).length !== allowed.length || Object.keys(raw).some((key) => !allowed.includes(key))) {
    return fail("فیلدهای فهرست دسته‌بندی یا برچسب نامعتبر است.");
  }
  const name = raw.name;
  const description = raw.description;
  const colorKey = raw.colorKey;
  if (typeof name !== "string" || name.length > 100 || !name.trim() || /[\x00-\x1f\x7f]/.test(name)) {
    return fail("نام باید بین ۱ تا ۱۰۰ نویسه باشد.");
  }
  const normalizedName = normalizeCustomerCatalogName(name);
  if (!normalizedName || normalizedName.length > 120) return fail("نام نرمال‌شده نامعتبر است.");
  if (typeof description !== "string" || description.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(description)) {
    return fail("توضیحات نامعتبر است.");
  }
  if (typeof colorKey !== "string" || !CUSTOMER_CLASSIFICATION_COLORS.includes(colorKey as CustomerClassificationColor)) {
    return fail("رنگ انتخاب‌شده معتبر نیست.");
  }
  let isActive = true;
  let updatedAt: Date | undefined;
  if (mode === "update") {
    if (raw.isActive !== "true" && raw.isActive !== "false") return fail("وضعیت فعال بودن نامعتبر است.");
    if (typeof raw.updatedAt !== "string" || !raw.updatedAt) return fail("نسخه فهرست نامعتبر است.");
    updatedAt = new Date(raw.updatedAt);
    if (!Number.isFinite(updatedAt.getTime()) || updatedAt.toISOString() !== raw.updatedAt) return fail("نسخه فهرست نامعتبر است.");
    isActive = raw.isActive === "true";
  }
  return { name: name.trim().replace(/\s+/g, " "), normalizedName, description: description.trim() || null, colorKey: colorKey as CustomerClassificationColor, isActive, ...(updatedAt ? { updatedAt } : {}) };
}

export function customerClassificationChanged(
  current: { customerType: CustomerTypeValue; categoryId: string | null; tagIds: string[] },
  next: CustomerClassificationInput,
) {
  const previousTags = [...current.tagIds].sort();
  return current.customerType !== next.customerType || current.categoryId !== next.categoryId || previousTags.length !== next.tagIds.length || previousTags.some((id, index) => id !== next.tagIds[index]);
}

export function customerCatalogColorClasses(colorKey: string) {
  const colors: Record<string, string> = {
    slate: "border-slate-400/40 bg-slate-500/10 text-slate-700 group-data-[theme=dark]/theme:text-slate-200",
    blue: "border-blue-400/40 bg-blue-500/10 text-blue-700 group-data-[theme=dark]/theme:text-blue-200",
    violet: "border-violet-400/40 bg-violet-500/10 text-violet-700 group-data-[theme=dark]/theme:text-violet-200",
    emerald: "border-emerald-400/40 bg-emerald-500/10 text-emerald-700 group-data-[theme=dark]/theme:text-emerald-200",
    amber: "border-amber-400/40 bg-amber-500/10 text-amber-800 group-data-[theme=dark]/theme:text-amber-200",
    rose: "border-rose-400/40 bg-rose-500/10 text-rose-700 group-data-[theme=dark]/theme:text-rose-200",
  };
  return colors[colorKey] ?? colors.slate;
}
