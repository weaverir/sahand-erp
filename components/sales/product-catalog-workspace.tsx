import Link from "next/link";
import {
  AlertTriangle,
  Cable,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Info,
  PackageSearch,
  Route,
  Search,
  ShieldCheck,
} from "lucide-react";
import {
  orderHero,
  orderMuted,
  orderPanel,
  orderTheme,
} from "@/components/orders/order-ui";
import {
  salesProductCatalogHref,
  type BomReadiness,
  type ProductReadiness,
  type RoutingReadiness,
} from "@/modules/sales/product-catalog-policy";
import type { readSalesProductCatalog } from "@/modules/sales/product-catalog-service";

type CatalogData = Awaited<ReturnType<typeof readSalesProductCatalog>>;
type Product = CatalogData["products"][number];

const unitLabels: Record<string, string> = {
  PIECE: "عدد",
  METER: "متر",
  KILOGRAM: "کیلوگرم",
  GRAM: "گرم",
  LITER: "لیتر",
  BOX: "جعبه",
  ROLL: "رول",
  SET: "ست",
};

const readinessMeta: Record<ProductReadiness, { label: string; tone: string }> = {
  READY: { label: "آماده از نظر ساختار فنی", tone: "bg-emerald-500/10 text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" },
  INCOMPLETE: { label: "نیازمند تکمیل ساختار فنی", tone: "bg-amber-500/10 text-amber-700 group-data-[theme=dark]/theme:text-amber-300" },
};

const bomMeta: Record<BomReadiness, { label: string; tone: string }> = {
  READY: { label: "BOM مؤثر و مصوب", tone: "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" },
  MISSING: { label: "فاقد BOM مؤثر", tone: "text-amber-700 group-data-[theme=dark]/theme:text-amber-300" },
  AMBIGUOUS: { label: "چند BOM مؤثر", tone: "text-rose-700 group-data-[theme=dark]/theme:text-rose-300" },
  INVALID: { label: "BOM ناقص یا دارای ردیف اختیاری", tone: "text-rose-700 group-data-[theme=dark]/theme:text-rose-300" },
};

const routingMeta: Record<RoutingReadiness, { label: string; tone: string }> = {
  READY: { label: "مسیر تولید مصوب", tone: "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" },
  MISSING: { label: "فاقد مسیر مصوب", tone: "text-amber-700 group-data-[theme=dark]/theme:text-amber-300" },
  AMBIGUOUS: { label: "چند مسیر مصوب", tone: "text-rose-700 group-data-[theme=dark]/theme:text-rose-300" },
  INVALID: { label: "مسیر تولید ناقص", tone: "text-rose-700 group-data-[theme=dark]/theme:text-rose-300" },
};

function fa(value: string | number) {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]).replace(/\./g, "٫");
}

function field(label: string, value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div key={label} className="rounded-xl bg-[var(--ord-subtle)] p-3">
      <dt className="text-[11px] text-[var(--ord-muted)]">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold">{fa(value)}</dd>
    </div>
  );
}

function InventoryPanel({ product, access }: { product: Product; access: boolean }) {
  if (!access) {
    return (
      <section className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
        <p className="text-sm font-bold">اطلاعات موجودی نمایش داده نمی‌شود</p>
        <p className="mt-1 text-xs leading-6 text-[var(--ord-muted)]">
          برای مشاهده موجودی انبار، مجوز سراسری warehouse.stock.view لازم است.
        </p>
      </section>
    );
  }

  const stock = product.inventory;
  if (!stock) return null;

  const metrics = [
    { label: "کل موجودی ثبت‌شده", value: stock.physical },
    { label: "موجودی قابل اتکا", value: stock.verified },
    { label: "رزروهای فعال", value: stock.reserved },
    { label: "آزاد قابل تخصیص", value: stock.freeVerified },
  ];

  return (
    <section className="rounded-xl border border-[var(--ord-border)] bg-[var(--ord-subtle)]/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-black">
            <PackageSearch size={16} aria-hidden="true" />
            وضعیت موجودی انبار
          </h3>
          <p className="mt-1 text-[11px] leading-5 text-[var(--ord-muted)]">
            تجمیع همه انبارها؛ موجودی ثبت‌شده با شمارش فیزیکی تازه یکسان نیست.
          </p>
        </div>
        <span className="rounded-full bg-blue-500/10 px-2.5 py-1 text-[10px] font-semibold text-blue-700 group-data-[theme=dark]/theme:text-blue-200">
          فقط خواندنی
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="rounded-lg border border-[var(--ord-border)] bg-[var(--ord-panel)] p-2.5">
            <dt className="text-[10px] leading-5 text-[var(--ord-muted)]">{metric.label}</dt>
            <dd className="mt-1 break-all text-base font-black tabular-nums">{fa(metric.value)} <span className="text-[10px] font-medium">{unitLabels[product.baseUnit] ?? product.baseUnit}</span></dd>
          </div>
        ))}
      </dl>

      {(stock.uncertain !== "0" || stock.restricted !== "0" || stock.uncoveredReservation !== "0" || stock.requiresMeasurement) && (
        <div className="mt-3 grid gap-2">
          {stock.uncertain !== "0" && (
            <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs leading-6 text-amber-800 group-data-[theme=dark]/theme:text-amber-200">
              موجودی نیازمند تأیید یا اندازه‌گیری: {fa(stock.uncertain)} {unitLabels[product.baseUnit] ?? product.baseUnit}
            </p>
          )}
          {stock.restricted !== "0" && (
            <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs leading-6 text-rose-800 group-data-[theme=dark]/theme:text-rose-200">
              موجودی قرنطینه، مسدود یا واقع در محل غیرفعال: {fa(stock.restricted)} {unitLabels[product.baseUnit] ?? product.baseUnit}
            </p>
          )}
          {stock.uncoveredReservation !== "0" && (
            <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs leading-6 text-rose-800 group-data-[theme=dark]/theme:text-rose-200">
              هشدار مغایرت: {fa(stock.uncoveredReservation)} {unitLabels[product.baseUnit] ?? product.baseUnit} از رزروهای فعال با موجودی قابل اتکا پوشش داده نمی‌شود.
            </p>
          )}
          {stock.requiresMeasurement && (
            <p className="text-[11px] leading-5 text-[var(--ord-muted)]">
              برای کالای متری، وزنی یا حجمی، فقط مقدار دارای گواهی اندازه‌گیری معتبر در موجودی قابل اتکا محاسبه می‌شود.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function ProductCard({ product, inventoryAccess }: { product: Product; inventoryAccess: boolean }) {
  const status = readinessMeta[product.readiness];
  const profile = product.profile;
  return (
    <article className="grid min-w-0 content-start gap-4 rounded-2xl border border-[var(--ord-border)] bg-[var(--ord-panel)] p-4 shadow-sm sm:p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-500/10 text-blue-700 group-data-[theme=dark]/theme:text-blue-200">
            <Cable size={21} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-base font-black">{product.name}</h2>
            <p className="mt-1 text-xs text-[var(--ord-muted)]" dir="ltr">{product.sku} · {unitLabels[product.baseUnit] ?? product.baseUnit}</p>
          </div>
        </div>
        <span className={`inline-flex max-w-full items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold ${status.tone}`}>
          {product.readiness === "READY" ? <CheckCircle2 size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}
          {status.label}
        </span>
      </div>

      {product.description && <p className="text-sm leading-6 text-[var(--ord-muted)]">{product.description}</p>}

      {profile && (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {field("کانکتور ورودی", profile.connectorFrom)}
          {field("کانکتور خروجی", profile.connectorTo)}
          {field("طول کابل (میلی‌متر)", profile.cableLengthMm)}
          {field("جنس هادی", profile.conductorMaterial)}
          {field("جنس روکش", profile.jacketMaterial)}
          {field("توان نامی (وات)", profile.ratedPowerW)}
          {field("جریان نامی (آمپر)", profile.ratedCurrentA)}
          {field("مدل چیپ", profile.hasChip ? profile.chipModel || "دارای چیپ" : "بدون چیپ")}
          {field("انتقال داده", profile.supportsData ? "پشتیبانی می‌شود" : "پشتیبانی نمی‌شود")}
        </dl>
      )}
      {profile?.technicalNotes && <p className="rounded-xl bg-[var(--ord-subtle)] p-3 text-xs leading-6 text-[var(--ord-muted)]">{profile.technicalNotes}</p>}

      <InventoryPanel product={product} access={inventoryAccess} />

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--ord-border)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-bold"><ClipboardList size={16} /> BOM</span>
            <span className={`text-xs font-semibold ${bomMeta[product.bomReadiness].tone}`}>{product.bom ? `نسخه ${fa(product.bom.versionNumber)}` : bomMeta[product.bomReadiness].label}</span>
          </div>
          <p className="mt-2 text-xs text-[var(--ord-muted)]">{product.bom ? `${fa(product.bom.lines.length)} قلم ماده در ساختار مصوب` : "برای برنامه‌ریزی تولید، BOM مصوب لازم است."}</p>
        </div>
        <div className="rounded-xl border border-[var(--ord-border)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-bold"><Route size={16} /> مسیر تولید</span>
            <span className={`text-xs font-semibold ${routingMeta[product.routingReadiness].tone}`}>{product.routing ? `نسخه ${fa(product.routing.versionNumber)}` : routingMeta[product.routingReadiness].label}</span>
          </div>
          <p className="mt-2 text-xs text-[var(--ord-muted)]">{product.routing ? `${fa(product.routing.steps.length)} مرحله در مسیر مصوب` : "برای برنامه‌ریزی تولید، مسیر مصوب لازم است."}</p>
        </div>
      </div>

      {product.bom && (
        <details className="rounded-xl border border-[var(--ord-border)] p-3">
          <summary className="cursor-pointer text-sm font-bold">مشاهده مواد و مقادیر BOM مصوب</summary>
          <p className="mt-2 flex items-start gap-2 text-xs leading-6 text-[var(--ord-muted)]">
            <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            مقدار ذخیره‌شده در BOM به‌ازای یک واحد محصول است. موتور تولید، مقدار بچ‌های ۱۰۰تایی و ضایعات مصوب را هنگام برنامه‌ریزی محاسبه می‌کند.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-right text-xs">
              <thead><tr className="border-b border-[var(--ord-border)] text-[var(--ord-muted)]"><th className="p-2">ماده</th><th className="p-2">کد</th><th className="p-2">مقدار پایه / یک محصول</th><th className="p-2">ضایعات</th><th className="p-2">اختیاری</th></tr></thead>
              <tbody>{product.bom.lines.map((line) => <tr key={line.id} className="border-b border-[var(--ord-border)] last:border-0"><td className="p-2 font-semibold">{line.name}</td><td className="p-2" dir="ltr">{line.sku}</td><td className="p-2 tabular-nums">{fa(line.quantityPerFinishedUnit)} {unitLabels[line.unit] ?? line.unit}</td><td className="p-2 tabular-nums">{fa(line.wastePercentage)}٪</td><td className="p-2">{line.isOptional ? "بله" : "خیر"}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}

      {product.routing && (
        <details className="rounded-xl border border-[var(--ord-border)] p-3">
          <summary className="cursor-pointer text-sm font-bold">مشاهده مراحل مسیر تولید مصوب</summary>
          <ol className="mt-3 grid gap-2">
            {product.routing.steps.map((step) => (
              <li key={step.id} className="flex items-start gap-3 rounded-lg bg-[var(--ord-subtle)] p-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-blue-600/10 text-xs font-black text-blue-700 group-data-[theme=dark]/theme:text-blue-200">{fa(step.sequence)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{step.operationName}</p>
                  <p className="mt-1 text-xs text-[var(--ord-muted)]">{step.operationCode}{step.workCenterCode ? ` · ${step.workCenterCode}` : ""}</p>
                </div>
                {step.requiresQC && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 group-data-[theme=dark]/theme:text-amber-300"><ShieldCheck size={12}/> کنترل کیفیت</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}

export default function SalesProductCatalogWorkspace({ data }: { data: CatalogData }) {
  const { products, query, pagination, inventoryAccess } = data;
  const from = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const to = Math.min(pagination.page * pagination.pageSize, pagination.total);

  return (
    <main dir="rtl" className={orderTheme}>
      <header className={orderHero}>
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15">
            <PackageSearch size={28} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-blue-100">Sahand ERP / فضای کاری فروش</p>
            <h1 className="mt-1 text-2xl font-black">کاتالوگ محصولات نهایی</h1>
            <p className="mt-2 max-w-2xl text-sm leading-7 text-blue-100">مشاهده محصولات فعال، مشخصات فنی، BOM مؤثر و مسیر تولید مصوب؛ این صفحه فقط خواندنی است.</p>
          </div>
        </div>
        <div className="rounded-xl bg-white/10 px-4 py-3 text-sm">
          <span className="block text-xs text-blue-100">تعداد محصولات منطبق</span>
          <strong className="mt-1 block text-2xl tabular-nums">{fa(pagination.total)}</strong>
        </div>
      </header>

      <section className={orderPanel}>
        <form action="/sales/catalog" method="get" className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="relative block">
            <span className="sr-only">جست‌وجوی کد یا نام محصول</span>
            <Search size={17} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ord-muted)]" aria-hidden="true" />
            <input name="q" defaultValue={query.q} maxLength={100} placeholder="جست‌وجو بر اساس کد یا نام محصول..." className="min-h-11 w-full rounded-xl border border-[var(--ord-border)] bg-[var(--ord-subtle)] py-2.5 pr-10 pl-3 text-sm text-[var(--ord-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ord-accent)]" />
          </label>
          <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800"><Search size={16} aria-hidden="true" /> جست‌وجو</button>
        </form>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className={orderMuted}>نمایش {fa(from)} تا {fa(to)} از {fa(pagination.total)} محصول فعال</p>
          <p className={orderMuted}>فقط نسخه‌های مصوب و مؤثر نمایش داده می‌شوند.</p>
        </div>
      </section>

      {products.length === 0 ? (
        <section className={`${orderPanel} grid justify-items-center gap-2 py-12 text-center`}>
          <PackageSearch size={32} className="text-[var(--ord-muted)]" aria-hidden="true" />
          <h2 className="font-bold">محصولی پیدا نشد</h2>
          <p className={orderMuted}>{query.q ? "عبارت جست‌وجو را تغییر دهید یا فیلتر را پاک کنید." : "هنوز محصول نهایی فعالی در کاتالوگ ثبت نشده است."}</p>
          {query.q && <Link href="/sales/catalog" className="mt-2 rounded-xl border border-[var(--ord-border)] px-4 py-2 text-sm font-semibold">پاک‌کردن جست‌وجو</Link>}
        </section>
      ) : (
        <section className="grid min-w-0 gap-3 xl:grid-cols-2" aria-label="فهرست محصولات نهایی">
          {products.map((product) => <ProductCard key={product.id} product={product} inventoryAccess={inventoryAccess} />)}
        </section>
      )}

      {pagination.totalPages > 1 && (
        <nav className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`} aria-label="صفحه‌بندی کاتالوگ">
          <p className={orderMuted}>صفحه {fa(pagination.page)} از {fa(pagination.totalPages)}</p>
          <div className="flex items-center gap-2">
            <Link aria-disabled={pagination.page <= 1} tabIndex={pagination.page <= 1 ? -1 : 0} href={salesProductCatalogHref(query, Math.max(1, pagination.page - 1))} className={`inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--ord-border)] px-3 text-sm font-semibold ${pagination.page <= 1 ? "pointer-events-none opacity-40" : "hover:border-[var(--ord-accent)]"}`}>
              <ChevronRight size={16} /> قبلی
            </Link>
            <Link aria-disabled={pagination.page >= pagination.totalPages} tabIndex={pagination.page >= pagination.totalPages ? -1 : 0} href={salesProductCatalogHref(query, Math.min(pagination.totalPages, pagination.page + 1))} className={`inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--ord-border)] px-3 text-sm font-semibold ${pagination.page >= pagination.totalPages ? "pointer-events-none opacity-40" : "hover:border-[var(--ord-accent)]"}`}>
              بعدی <ChevronLeft size={16} />
            </Link>
          </div>
        </nav>
      )}

      <section className="flex items-start gap-3 rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
        <Info size={18} className="mt-0.5 shrink-0 text-blue-700 group-data-[theme=dark]/theme:text-blue-200" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-bold">محدوده این مرحله</p>
          <p className={orderMuted}>این کاتالوگ فقط اطلاعات محصول، BOM و مسیر مصوب را نمایش می‌دهد. موجودی قابل فروش و رزروشده، وضعیت سفارش‌های در حال تولید و درخواست تعریف محصول در مراحل مستقل بعدی اضافه می‌شوند. هیچ داده‌ای از انبار یا تولید در این صفحه تغییر نمی‌کند.</p>
        </div>
      </section>
    </main>
  );
}
