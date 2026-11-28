/** Strict, side-effect-free validation of Supplier master records. */
export type SupplierWrite = {
  code?: string;
  name?: string;
  nationalId?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  isActive?: boolean;
};
export type SupplierParseResult =
  | { ok: true; value: SupplierWrite }
  | { ok: false; error: string };

const FIELDS = ["code", "name", "nationalId", "phone", "email", "address", "isActive"] as const;
const LIMITS = { code: 64, name: 150, nationalId: 32, phone: 40, email: 254, address: 500 } as const;
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function parseSupplierWrite(input: unknown, mode: "create" | "update"): SupplierParseResult {
  if (!isObject(input)) return { ok: false, error: "اطلاعات تأمین‌کننده باید یک شیء باشد." };
  const keys = Object.keys(input);
  if (keys.length === 0 || keys.some(key => !(FIELDS as readonly string[]).includes(key))) {
    return { ok: false, error: "فیلد ناشناخته یا درخواست خالی مجاز نیست." };
  }
  if (mode === "create" && (typeof input.code !== "string" || typeof input.name !== "string")) {
    return { ok: false, error: "کد و نام تأمین‌کننده اجباری هستند." };
  }
  if (mode === "create" && "isActive" in input) {
    return { ok: false, error: "وضعیت اولیه تأمین‌کننده باید فعال باشد." };
  }
  const value: SupplierWrite = {};
  for (const key of FIELDS) {
    if (!(key in input)) continue;
    const field = input[key];
    if (key === "isActive") {
      if (typeof field !== "boolean") return { ok: false, error: "وضعیت باید فعال یا غیرفعال باشد." };
      value.isActive = field;
      continue;
    }
    if (field === null && key !== "code" && key !== "name") {
      value[key] = null;
      continue;
    }
    if (typeof field !== "string") return { ok: false, error: `مقدار ${key} نامعتبر است.` };
    let text = field.trim();
    if (text.length > LIMITS[key]) return { ok: false, error: `طول ${key} بیش از حد مجاز است.` };
    if (key === "code") {
      text = text.toUpperCase();
      if (!CODE_PATTERN.test(text)) return { ok: false, error: "کد تأمین‌کننده فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد." };
    }
    if (key === "name" && !text) return { ok: false, error: "نام تأمین‌کننده نمی‌تواند خالی باشد." };
    if (key === "email" && text && !EMAIL_PATTERN.test(text)) return { ok: false, error: "ایمیل تأمین‌کننده معتبر نیست." };
    if (key === "nationalId" && text && !/^(?=.*[0-9۰-۹٠-٩])[0-9۰-۹٠-٩-]+$/.test(text)) return { ok: false, error: "شناسه ملی باید شامل رقم باشد." };
    if (key === "code") value.code = text;
    else if (key === "name") value.name = text;
    else value[key] = text || null;
  }
  return { ok: true, value };
}

export type SupplierFilters = { page: number; search: string; status: "all" | "active" | "inactive" };
export function parseSupplierFilters(params: URLSearchParams):
  | { ok: true; value: SupplierFilters }
  | { ok: false; error: string } {
  const keys = [...params.keys()];
  if (keys.some(key => !["page", "search", "status"].includes(key)) || new Set(keys).size !== keys.length) {
    return { ok: false, error: "پارامتر تکراری یا ناشناخته مجاز نیست." };
  }
  const page = params.get("page") ?? "1";
  const search = (params.get("search") ?? "").trim();
  const status = params.get("status") ?? "all";
  if (!/^[1-9]\d{0,5}$/.test(page) || Number(page) > 100000) return { ok: false, error: "شماره صفحه نامعتبر است." };
  if (search.length > 80) return { ok: false, error: "عبارت جست‌وجو بیش از حد طولانی است." };
  if (status !== "all" && status !== "active" && status !== "inactive") return { ok: false, error: "فیلتر وضعیت نامعتبر است." };
  return { ok: true, value: { page: Number(page), search, status } };
}
