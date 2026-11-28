/** Strict parser shared by movement list API and tests; no database access. */
export type WarehouseMovementQuery = {
  page: number;
  limit: number;
  search?: string;
  warehouseId?: string;
  movementType?: string;
  status?: string;
};

export const MOVEMENT_TYPES = [
  "RECEIPT", "ISSUE", "TRANSFER", "ADJUSTMENT",
  "PRODUCTION_CONSUMPTION", "PRODUCTION_OUTPUT", "SALES_SHIPMENT",
  "RETURN", "REVERSAL",
] as const;
export const DOCUMENT_STATUSES = ["DRAFT", "POSTED", "CANCELLED"] as const;
const ALLOWED = new Set(["page", "limit", "search", "warehouseId", "movementType", "status"]);

export function parseWarehouseMovementQuery(params: URLSearchParams): WarehouseMovementQuery {
  for (const key of params.keys()) {
    if (!ALLOWED.has(key) || params.getAll(key).length !== 1) {
      throw new Error("پارامترهای گزارش گردش انبار معتبر نیستند.");
    }
  }
  const integer = (key: string, fallback: number, max: number) => {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^[1-9][0-9]*$/.test(value)) throw new Error(`مقدار ${key} معتبر نیست.`);
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed > max) throw new Error(`مقدار ${key} خارج از محدوده است.`);
    return parsed;
  };
  const page = integer("page", 1, 100000);
  const limit = integer("limit", 20, 100);
  const search = params.get("search")?.trim() || undefined;
  const warehouseId = params.get("warehouseId")?.trim() || undefined;
  const movementType = params.get("movementType")?.trim() || undefined;
  const status = params.get("status")?.trim() || undefined;
  if (search && search.length > 100) throw new Error("جست‌وجو طولانی است.");
  if (warehouseId && (warehouseId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(warehouseId))) {
    throw new Error("شناسه انبار معتبر نیست.");
  }
  if (movementType && !MOVEMENT_TYPES.some(t => t === movementType)) throw new Error("نوع گردش نامعتبر است.");
  if (status && !DOCUMENT_STATUSES.some(s => s === status)) throw new Error("وضعیت سند نامعتبر است.");
  return { page, limit, search, warehouseId, movementType, status };
}
