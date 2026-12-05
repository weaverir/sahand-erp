/**
 * Read-only sales catalog query and readiness policy.
 * No database, Next.js, or React imports are allowed in this module.
 */
export type SalesProductCatalogQuery = {
  q: string;
  page: number;
};

export type ProductBomState = {
  versionCount: number;
  lineCount: number;
  hasOptionalLines: boolean;
};

export type ProductRoutingState = {
  versionCount: number;
  stepCount: number;
};

export type BomReadiness = "READY" | "MISSING" | "AMBIGUOUS" | "INVALID";
export type RoutingReadiness = "READY" | "MISSING" | "AMBIGUOUS" | "INVALID";
export type ProductReadiness = "READY" | "INCOMPLETE";

export class SalesProductCatalogError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "SalesProductCatalogError";
    this.statusCode = statusCode;
  }
}

const MAX_PAGE = 10000;
const MAX_SEARCH_LENGTH = 100;

function fail(message: string, statusCode = 400): never {
  throw new SalesProductCatalogError(message, statusCode);
}

export function parseSalesProductCatalogQuery(
  raw: Record<string, unknown> | null | undefined,
): SalesProductCatalogQuery {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { q: "", page: 1 };
  }

  if (Object.keys(raw).some((key) => key !== "q" && key !== "page")) {
    fail("پارامتر جست‌وجوی کاتالوگ معتبر نیست.");
  }

  const rawSearch = raw.q ?? "";
  if (typeof rawSearch !== "string") {
    fail("عبارت جست‌وجو باید یک متن باشد.");
  }

  const q = rawSearch.trim();
  if (q.length > MAX_SEARCH_LENGTH || /[\x00-\x1f\x7f]/.test(q)) {
    fail("عبارت جست‌وجو معتبر نیست یا بیش از حد طولانی است.");
  }

  const rawPage = raw.page ?? "1";
  if (typeof rawPage !== "string" || !/^[1-9]\d{0,4}$/.test(rawPage)) {
    fail("شماره صفحه معتبر نیست.");
  }

  const page = Number(rawPage);
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) {
    fail("شماره صفحه خارج از محدوده مجاز است.");
  }

  return { q, page };
}

export function resolveBomReadiness(bom: ProductBomState): BomReadiness {
  if (bom.versionCount > 1) return "AMBIGUOUS";
  if (bom.versionCount === 0) return "MISSING";
  if (bom.lineCount === 0 || bom.hasOptionalLines) return "INVALID";
  return "READY";
}

export function resolveRoutingReadiness(routing: ProductRoutingState): RoutingReadiness {
  if (routing.versionCount > 1) return "AMBIGUOUS";
  if (routing.versionCount === 0) return "MISSING";
  if (routing.stepCount === 0) return "INVALID";
  return "READY";
}

export function resolveProductReadiness(
  bom: BomReadiness,
  routing: RoutingReadiness,
): ProductReadiness {
  return bom === "READY" && routing === "READY" ? "READY" : "INCOMPLETE";
}

export function salesProductCatalogHref(
  query: SalesProductCatalogQuery,
  page = query.page,
): string {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  if (page > 1) params.set("page", String(page));
  const encoded = params.toString();
  return encoded ? `/sales/catalog?${encoded}` : "/sales/catalog";
}
