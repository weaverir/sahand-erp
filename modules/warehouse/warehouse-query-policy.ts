/** Strict, read-only request parameter validation. No database access. */
export type WarehouseQuery = {
  page: number;
  limit: number;
  search?: string;
  itemType?: string;
  warehouseId?: string;
};

const ITEM_TYPES = new Set([
  "RAW_MATERIAL", "COMPONENT", "FINISHED_GOOD", "SEMI_FINISHED", "PACKAGING", "CONSUMABLE",
]);
const ALLOWED_KEYS = new Set(["page", "limit", "search", "itemType", "warehouseId"]);

export function parseWarehouseQuery(params: URLSearchParams): WarehouseQuery {
  for (const key of params.keys()) {
    if (!ALLOWED_KEYS.has(key) || params.getAll(key).length !== 1) {
      throw new Error("پارامترهای درخواست انبار معتبر نیستند.");
    }
  }
  const parseNumber = (key: string, fallback: number, max: number) => {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^[1-9][0-9]*$/.test(value)) throw new Error(`پارامتر ${key} معتبر نیست.`);
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number > max) throw new Error(`پارامتر ${key} خارج از محدوده است.`);
    return number;
  };
  const page = parseNumber("page", 1, 100000);
  const limit = parseNumber("limit", 20, 100);
  const search = params.get("search")?.trim() || undefined;
  const itemType = params.get("itemType")?.trim() || undefined;
  const warehouseId = params.get("warehouseId")?.trim() || undefined;
  if (search && search.length > 100) throw new Error("جست‌وجو بیش از حد طولانی است.");
  if (itemType && !ITEM_TYPES.has(itemType)) throw new Error("نوع کالا معتبر نیست.");
  if (warehouseId && (warehouseId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(warehouseId))) throw new Error("شناسه انبار معتبر نیست.");
  return { page, limit, search, itemType, warehouseId };
}
