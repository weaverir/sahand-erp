"use client";

import { productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";

import MrpPurchasePanel from "./mrp-purchase-panel";
import WorkOrderPurchasePanel from "./work-order-purchase-panel";

type ItemUnit =
  | "PIECE" | "METER" | "KILOGRAM" | "GRAM" | "LITER"
  | "BOX" | "ROLL" | "SET";

type CatalogProduct = {
  id: string;
  sku: string;
  name: string;
  baseUnit: ItemUnit;
  itemType: "FINISHED_GOOD";
};

type MrpLine = {
  itemId: string;
  sku: string;
  name: string;
  baseUnit: ItemUnit;
  required: string;
  allocatedFromStock: string;
  uncovered: string;
  uncertainStockExcluded: string;
  type: "MAKE" | "BUY" | "UNRESOLVED";
};

type MrpResult = {
  complete: boolean;
  issues: string[];
  lines: MrpLine[];
};

type ApiEnvelope<T> = {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
};

type ItemsPayload = {
  items: CatalogProduct[];
  pagination: { page: number; total: number; totalPages: number };
};

const unitNames: Record<ItemUnit, string> = {
  PIECE: "عدد",
  METER: "متر",
  KILOGRAM: "کیلوگرم",
  GRAM: "گرم",
  LITER: "لیتر",
  BOX: "جعبه",
  ROLL: "رول",
  SET: "ست",
};

const typeNames: Record<MrpLine["type"], string> = {
  MAKE: "ساخت",
  BUY: "تأمین / خرید",
  UNRESOLVED: "نیازمند بررسی",
};

const indivisibleUnits = new Set<ItemUnit>(["PIECE", "BOX", "ROLL", "SET"]);

function validQuantity(quantity: string, unit: ItemUnit | undefined): boolean {
  if (!unit || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/.test(quantity)) {
    return false;
  }
  if (Number(quantity) <= 0) return false;
  if (indivisibleUnits.has(unit) && quantity.includes(".")) {
    return false;
  }
  return true;
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error(`پاسخ سرور قابل خواندن نیست (HTTP ${response.status}).`);
  }
}

/**
 * Read the real catalog without touching React state.
 * It is shared by the initial load and user-triggered searches.
 */
async function fetchCatalog(term: string, signal?: AbortSignal): Promise<ItemsPayload> {
  const params = new URLSearchParams({
    itemType: "FINISHED_GOOD",
    limit: "100",
    page: "1",
  });
  if (term.trim()) params.set("search", term.trim());

  const response = await fetch(`/api/items?${params.toString()}`, {
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const json = await readJson<ApiEnvelope<ItemsPayload>>(response);

  if (!response.ok || !json.success || !json.data) {
    throw new Error(json.error ?? json.message ?? `خطای HTTP ${response.status}`);
  }
  if (!Array.isArray(json.data.items)) {
    throw new Error("فهرست کالاهای دریافتی نامعتبر است.");
  }

  return json.data;
}

export default function MrpPreviewClient({ canViewLinkedPurchases = false }: { canViewLinkedPurchases?: boolean }) {
  const [search, setSearch] = useState("");
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState("1000");
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [result, setResult] = useState<MrpResult | null>(null);

  const loadProducts = useCallback(async (term: string) => {
    setLoadingCatalog(true);
    setCatalogError("");
    setResult(null);
    setPreviewError("");

    try {
      const data = await fetchCatalog(term);

      setProducts(data.items);
      setCatalogTotal(data.pagination?.total ?? data.items.length);
      setSelectedId((previous) =>
        data.items.some((item) => item.id === previous)
          ? previous
          : (data.items[0]?.id ?? "")
      );
    } catch (error) {
      setProducts([]);
      setCatalogTotal(0);
      setSelectedId("");
      setCatalogError(error instanceof Error ? error.message : "خطا در دریافت محصولات.");
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    // The initial fetch is asynchronous. No synchronous setState call is made
    // from this effect, and a stale response cannot update an unmounted page.
    let active = true;
    const controller = new AbortController();

    void fetchCatalog("", controller.signal)
      .then((data) => {
        if (!active) return;
        setProducts(data.items);
        setCatalogTotal(data.pagination?.total ?? data.items.length);
        setSelectedId(data.items[0]?.id ?? "");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setProducts([]);
        setCatalogTotal(0);
        setSelectedId("");
        setCatalogError(error instanceof Error ? error.message : "خطا در دریافت محصولات.");
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const selectedProduct = products.find((product) => product.id === selectedId);
  const quantityOk = validQuantity(quantity, selectedProduct?.baseUnit);
  const canCalculate = Boolean(selectedProduct) && quantityOk && !calculating && !loadingCatalog;
  const hasPurchaseShortage = result?.lines.some(
    (line) => line.type === "BUY" && Number(line.uncovered) > 0
  ) ?? false;

  function onSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loadingCatalog) void loadProducts(search);
  }

  async function onPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCalculate || !selectedProduct) return;
    setCalculating(true);
    setPreviewError("");
    setResult(null);

    try {
      const response = await fetch("/api/production/mrp/preview", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderLines: [{ itemId: selectedProduct.id, quantity }],
        }),
      });
      const json = await readJson<ApiEnvelope<MrpResult>>(response);

      if (!response.ok || !json.success || !json.data) {
        throw new Error(json.error ?? json.message ?? `خطای HTTP ${response.status}`);
      }
      if (!Array.isArray(json.data.lines) || !Array.isArray(json.data.issues)) {
        throw new Error("خروجی محاسبه MRP نامعتبر است.");
      }
      setResult(json.data);
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "محاسبه نیاز مواد ناموفق بود.");
    } finally {
      setCalculating(false);
    }
  }

  return (
    <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
      <header className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
        <div className="flex items-center gap-3 min-w-0">
          <Calculator className="shrink-0 text-sky-300" size={30} />
          <div>
            <h1 className="text-2xl font-bold leading-tight [overflow-wrap:anywhere]">پیش‌نمایش نیاز مواد (MRP)</h1>
            <p className="mt-2 text-sm text-blue-100">پیش‌نمایش آزاد خواندنی است؛ ثبت درخواست مرتبط فقط از بخش دستور تولید و با مجوز خرید امکان دارد.</p>
          </div>
        </div>
      </header>

      {canViewLinkedPurchases && <WorkOrderPurchasePanel />}

      <section className="p-4 sm:p-6 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm">
        <h2 className="mb-4 font-bold leading-7 [overflow-wrap:anywhere]">۱. انتخاب محصول ثبت‌شده در دیتابیس</h2>
        <form onSubmit={onSearch} className="mb-4 flex flex-wrap gap-2 min-w-0">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={100}
            aria-label="جست‌وجوی کد یا نام محصول"
            placeholder="جست‌وجوی نام یا کد محصول..."
            className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 flex-1"
          />
          <button type="submit" disabled={loadingCatalog} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">
            <Search size={16} /> جست‌وجو
          </button>
          <button type="button" disabled={loadingCatalog} onClick={() => { setSearch(""); void loadProducts(""); }} className="inline-flex items-center gap-2 rounded-xl border border-[var(--prd-border)] px-3 py-2 text-sm disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)]">
            <RefreshCw size={16} /> بازنشانی
          </button>
        </form>

        {loadingCatalog && <p className="flex items-center gap-2 text-sm text-[var(--prd-muted)]"><Loader2 size={16} className="animate-spin" /> در حال دریافت محصولات واقعی...</p>}
        {catalogError && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 group-data-[theme=dark]/theme:bg-red-950/40 p-3 text-sm text-red-700 group-data-[theme=dark]/theme:text-red-300">{catalogError}</p>}
        {!loadingCatalog && !catalogError && products.length === 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 group-data-[theme=dark]/theme:bg-amber-950/40 p-4 text-sm leading-7 text-amber-900 group-data-[theme=dark]/theme:text-amber-200 min-w-0">
            <div className="flex items-center gap-2 font-bold min-w-0"><AlertTriangle size={18} /> محصول نهایی ثبت‌شده‌ای یافت نشد.</div>
            <p className="mt-2">این فهرست مستقیماً از API واقعی کالا دریافت می‌شود. داده‌های نمایشی صفحه قدیمی کالا و BOM در محاسبه دخالت ندارند. تا زمان ثبت و تأیید محصول و BOM در دیتابیس، محاسبه امکان‌پذیر نیست.</p>
          </div>
        )}
        {!loadingCatalog && !catalogError && products.length > 0 && (
          <>
            <label htmlFor="mrp-product" className="mb-2 block text-sm font-medium min-w-0 max-w-full">محصول نهایی</label>
            <select
              id="mrp-product"
              value={selectedId}
              onChange={(event) => { setSelectedId(event.target.value); setResult(null); setPreviewError(""); }}
              className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50"
            >
              {products.map((product) => <option key={product.id} value={product.id}>{product.sku} — {product.name} ({unitNames[product.baseUnit]})</option>)}
            </select>
            <p className="mt-2 text-xs text-[var(--prd-muted)]">{catalogTotal} محصول مطابق جست‌وجو در دیتابیس وجود دارد. حداکثر ۱۰۰ نتیجه اول نمایش داده می‌شود؛ برای سایر محصولات جست‌وجو کن.</p>
          </>
        )}
      </section>

      {selectedProduct && (
        <section className="p-4 sm:p-6 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm">
          <h2 className="mb-4 font-bold leading-7 [overflow-wrap:anywhere]">۲. مقدار درخواست</h2>
          <form onSubmit={onPreview} className="flex flex-wrap items-end gap-3 min-w-0">
            <div className="min-w-[180px] flex-1 min-w-0">
              <label htmlFor="mrp-quantity" className="mb-2 block text-sm min-w-0 max-w-full">مقدار تولید موردنظر ({unitNames[selectedProduct.baseUnit]})</label>
              <input
                id="mrp-quantity"
                type="text"
                inputMode={indivisibleUnits.has(selectedProduct.baseUnit) ? "numeric" : "decimal"}
                dir="ltr"
                value={quantity}
                onChange={(event) => { setQuantity(event.target.value); setResult(null); setPreviewError(""); }}
                className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50"
              />
              {!quantityOk && <p role="alert" className="mt-2 text-xs text-red-600 group-data-[theme=dark]/theme:text-red-300">مقدار مثبت و معتبر وارد کن. برای واحدهای شمارشی تعداد باید صحیح باشد.</p>}
            </div>
            <button type="submit" disabled={!canCalculate} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">
              {calculating ? <Loader2 size={17} className="animate-spin" /> : <Calculator size={17} />}
              محاسبه نیاز مواد
            </button>
          </form>
          {previewError && <p role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 group-data-[theme=dark]/theme:bg-red-950/40 p-3 text-sm text-red-700 group-data-[theme=dark]/theme:text-red-300">{previewError}</p>}
        </section>
      )}

      {result && (
        <section className="p-4 sm:p-6 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm">
          <div className="mb-4 flex flex-wrap items-center gap-2 min-w-0">
            {result.complete ? <CheckCircle2 size={20} className="text-emerald-600 group-data-[theme=dark]/theme:text-emerald-300" /> : <AlertTriangle size={20} className="text-amber-600 group-data-[theme=dark]/theme:text-amber-300" />}
            <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">۳. نتیجه محاسبه</h2>
            <span className="rounded-lg bg-[var(--prd-soft)] px-2 py-1 text-xs text-[var(--prd-muted)] [[data-theme=dark]_&]:bg-white/10">
              {result.complete ? "BOM بدون مانع ساختاری" : "نیازمند تکمیل یا رفع اشکال BOM"}
            </span>
          </div>
          {result.complete && hasPurchaseShortage && (
            <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 group-data-[theme=dark]/theme:bg-amber-950/40 p-3 text-sm text-amber-900 group-data-[theme=dark]/theme:text-amber-200">BOM قابل محاسبه است، اما برای بعضی مواد کمبود وجود دارد. این پیش‌نمایش درخواست خرید ایجاد نمی‌کند.</p>
          )}
          {result.issues.length > 0 && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 group-data-[theme=dark]/theme:bg-amber-950/40 p-3 text-sm text-amber-900 group-data-[theme=dark]/theme:text-amber-200 min-w-0">
              <p className="mb-2 font-bold">موانع برنامه‌ریزی</p>
              <ul className="list-inside list-disc space-y-1" dir="ltr">{result.issues.map((issue, i) => <li key={`${i}-${issue}`} className="break-words text-left">{issue}</li>)}</ul>
            </div>
          )}
          <div className="overflow-x-auto min-w-0 max-w-full rounded-xl">
            <table className="w-full min-w-[760px] text-right text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5">
              <thead className="bg-[var(--prd-soft)] text-[var(--prd-muted)] [[data-theme=dark]_&]:bg-white/10">
                <tr>
                  <th className="p-3">کالا</th><th className="p-3">نوع نیاز</th><th className="p-3">نیاز کل</th><th className="p-3">تأمین از موجودی قابل اتکا</th><th className="p-3">کمبود / باقیمانده</th><th className="p-3">موجودی نامطمئن کنارگذاشته‌شده</th>
                </tr>
              </thead>
              <tbody>
                {result.lines.map((line) => (
                  <tr key={line.itemId} className="border-b border-[var(--prd-border)]">
                    <td className="p-3"><span className="font-medium">{line.name}</span><div className="text-xs text-[var(--prd-muted)] min-w-0" dir="ltr">{line.sku}</div></td>
                    <td className="p-3">{typeNames[line.type]}</td>
                    <td className="p-3" dir="ltr">{line.required} {unitNames[line.baseUnit]}</td>
                    <td className="p-3" dir="ltr">{line.allocatedFromStock}</td>
                    <td className={`p-3 font-bold ${Number(line.uncovered) > 0 ? "text-amber-600 group-data-[theme=dark]/theme:text-amber-300" : "text-emerald-600 group-data-[theme=dark]/theme:text-emerald-300"}`} dir="ltr">{line.uncovered}</td>
                    <td className="p-3" dir="ltr">{line.uncertainStockExcluded}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.complete && result.issues.length === 0 && hasPurchaseShortage && <MrpPurchasePanel lines={result.lines.filter(line => line.type === "BUY" && Number(line.uncovered) > 0)} />}
          {result.lines.length === 0 && <p className="text-sm text-[var(--prd-muted)]">ردیفی برای نمایش وجود ندارد.</p>}
        </section>
      )}

      <aside className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 group-data-[theme=dark]/theme:bg-sky-950/40 p-4 text-sm leading-7 text-sky-900 group-data-[theme=dark]/theme:text-sky-200 border-[var(--prd-border)]">
        <ShieldCheck className="mt-1 shrink-0" size={18} />
        <p>این صفحه فقط داده‌های واقعی ERP را می‌خواند. مقدار اعلامی رول، موجودی اندازه‌گیری‌نشده و بچ‌های تأییدنشده، موجودی قطعی محسوب نمی‌شوند. نتیجه MRP فعلاً مبنای رزرو، قول تحویل یا خرید خودکار نیست.</p>
      </aside>
    </main>
  );
}
