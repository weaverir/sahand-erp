"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight,
  ClipboardList, Loader2, PackageSearch, RefreshCw, Search, Warehouse,
} from "lucide-react";

type View = "availability" | "reservations";
type WarehouseOption = { id: string; code: string; name: string };
type Pagination = { page: number; limit: number; total: number; totalPages: number };
type AvailabilityRow = {
  itemId: string; sku: string; name: string; itemType: string; baseUnit: string;
  physical: string; verified: string; uncertain: string; restricted: string;
  reserved: string; freeVerified: string; uncoveredReservation: string;
  requiresMeasurement: boolean;
};
type ReservationRow = {
  id: string; quantity: string; referenceType: string; referenceId: string; createdAt: string;
  batchNumber: string | null;
  item: { id: string; sku: string; name: string; baseUnit: string };
  location: { id: string; code: string; name: string; warehouse: WarehouseOption };
};
type CommonData = { pagination: Pagination; warehouses: WarehouseOption[]; asOf: string };
type AvailabilityData = CommonData & { items: AvailabilityRow[] };
type ReservationsData = CommonData & { reservations: ReservationRow[] };
type Envelope<T> = { success: boolean; data?: T; error?: string };

const ITEM_TYPE_OPTIONS = [
  ["", "همه انواع کالا"], ["RAW_MATERIAL", "مواد اولیه"], ["COMPONENT", "قطعه"],
  ["SEMI_FINISHED", "نیمه‌ساخته"], ["FINISHED_GOOD", "محصول نهایی"],
  ["PACKAGING", "بسته‌بندی"], ["CONSUMABLE", "مصرفی"],
] as const;
const UNITS: Record<string, string> = {
  PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم", GRAM: "گرم",
  LITER: "لیتر", BOX: "جعبه", ROLL: "رول", SET: "ست",
};

function pretty(value: string) {
  const [whole, fraction] = value.split(".");
  const intPart = BigInt(whole || "0").toLocaleString("fa-IR");
  return fraction ? `${intPart}٫${fraction}` : intPart;
}
function isPositive(value: string) { return /^\d+(?:\.\d+)?$/.test(value) && /[1-9]/.test(value); }

const fieldClass = "h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#10172e] group-data-[theme=dark]/theme:text-white";
const cardClass = "rounded-2xl border border-slate-200/80 bg-white/80 p-4 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80";

export default function WarehouseReadClient({ initialView }: { initialView: View }) {
  const [draftSearch, setDraftSearch] = useState("");
  const [draftWarehouse, setDraftWarehouse] = useState("");
  const [draftType, setDraftType] = useState("");
  const [filters, setFilters] = useState({ search: "", warehouseId: "", itemType: "" });
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<AvailabilityData | ReservationsData | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    let active = true;
    const query = new URLSearchParams({ page: String(page), limit: "20" });
    if (filters.search) query.set("search", filters.search);
    if (filters.warehouseId) query.set("warehouseId", filters.warehouseId);
    if (filters.itemType && initialView === "availability") query.set("itemType", filters.itemType);
    const endpoint = initialView === "availability" ? "availability" : "reservations";

    fetch(`/api/warehouse/${endpoint}?${query.toString()}`, {
      credentials: "same-origin", signal: abort.signal, cache: "no-store",
    }).then(async (response) => {
      const json = await response.json() as Envelope<AvailabilityData | ReservationsData>;
      if (!response.ok || !json.success || !json.data) {
        throw new Error(json.error || `خطای HTTP ${response.status}`);
      }
      return json.data;
    }).then((result) => {
      if (!active) return;
      setData(result);
      setError("");
      setLoading(false);
    }).catch((caught: unknown) => {
      if (!active) return;
      setError(caught instanceof Error ? caught.message : "دریافت داده‌ها ناموفق بود.");
      setData(null);
      setLoading(false);
    });

    return () => { active = false; abort.abort(); };
  }, [filters, initialView, page, reload]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const search = draftSearch.trim();
    if (search.length > 100) { setError("عبارت جست‌وجو نباید بیش از ۱۰۰ نویسه باشد."); return; }
    setLoading(true);
    setError("");
    setPage(1);
    setFilters({ search, warehouseId: draftWarehouse, itemType: draftType });
    setReload(current => current + 1);
  };
  const changePage = (target: number) => { setLoading(true); setPage(target); };
  const refresh = () => { setLoading(true); setReload(current => current + 1); };

  const availability = initialView === "availability" ? data as AvailabilityData | null : null;
  const reservations = initialView === "reservations" ? data as ReservationsData | null : null;
  const rows = availability?.items ?? [];
  const total = data?.pagination.total ?? 0;
  const issues = rows.filter(row => isPositive(row.uncoveredReservation)).length;
  const uncertain = rows.filter(row => isPositive(row.uncertain)).length;

  return (
    <section className="space-y-5" dir="rtl">
      <div className={`${cardClass} space-y-3 p-5 sm:p-7`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <h1 className="flex items-center gap-2 text-xl font-black text-slate-900 sm:text-2xl group-data-[theme=dark]/theme:text-white">
              <Warehouse size={24} aria-hidden="true" />
              {initialView === "availability" ? "موجودی و قابلیت استفاده" : "رزروهای فعال انبار"}
            </h1>
            <p className="max-w-3xl text-sm leading-7 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">
              داده‌های واقعی دفتر انبار؛ این صفحه فقط خواندنی است و هیچ موجودی یا رزروی را تغییر نمی‌دهد.
            </p>
          </div>
          <button type="button" onClick={refresh} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:text-slate-100">
            <RefreshCw size={16} aria-hidden="true" /> تازه‌سازی
          </button>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 text-sm group-data-[theme=dark]/theme:border-white/10">
          <Link href="/warehouse" className="rounded-lg px-4 py-2 font-medium text-slate-500 hover:text-blue-600">خانه انبار</Link>
          <Link href="/warehouse/stock" aria-current={initialView === "availability" ? "page" : undefined} className={`rounded-lg px-4 py-2 font-semibold ${initialView === "availability" ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 group-data-[theme=dark]/theme:bg-white/10 group-data-[theme=dark]/theme:text-white"}`}>موجودی</Link>
          <Link href="/warehouse/reservations" aria-current={initialView === "reservations" ? "page" : undefined} className={`rounded-lg px-4 py-2 font-semibold ${initialView === "reservations" ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 group-data-[theme=dark]/theme:bg-white/10 group-data-[theme=dark]/theme:text-white"}`}>رزروهای فعال</Link>
          <Link href="/warehouse/movements" className="rounded-lg bg-slate-100 px-4 py-2 font-semibold text-slate-700 group-data-[theme=dark]/theme:bg-white/10 group-data-[theme=dark]/theme:text-white">گردش‌ها</Link>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-3">{[["موجودی آزاد دفتری","قابل‌اتکا پس از کسر رزرو؛ نه شمارش فیزیکی"],["رزروشده","برای کار دیگری تعهد شده است"],["قرنطینه / نامطمئن","نیازمند بررسی کیفیت یا اندازه‌گیری"]].map(([label,detail])=><div key={label} className={`${cardClass} p-3`}><strong className="text-sm">{label}</strong><p className="mt-1 text-xs opacity-75">{detail}</p></div>)}</div>
      <div className="flex items-start gap-3 rounded-2xl border border-amber-300/50 bg-amber-50/70 p-4 text-sm leading-7 text-amber-900 group-data-[theme=dark]/theme:border-amber-400/20 group-data-[theme=dark]/theme:bg-amber-400/10 group-data-[theme=dark]/theme:text-amber-100">
        <AlertTriangle size={20} className="mt-1 shrink-0" aria-hidden="true" />
        <p>متراژ، وزن و حجم فاقد مدرک اندازه‌گیری، و موجودی بدون بچ تأییدشده، در ستون «نامطمئن» قرار می‌گیرند. عدد «قابل استفاده دفتری» جایگزین شمارش فیزیکی یا تأیید فروش نیست. رزرو فعال از موجودی قابل‌اتکای دفتری کسر می‌شود.</p>
      </div>

      <form onSubmit={applyFilters} className={`${cardClass} grid gap-3 md:grid-cols-4`}>
        <label className="space-y-1 text-xs font-semibold text-slate-600 group-data-[theme=dark]/theme:text-slate-200 md:col-span-2">
          <span>جست‌وجوی کالا / شناسه سفارش</span>
          <div className="relative"><Search size={17} className="pointer-events-none absolute right-3 top-3 text-slate-400" aria-hidden="true" /><input className={`${fieldClass} pr-10`} placeholder={initialView === "availability" ? "نام یا کد کالا" : "نام کالا، کد یا مرجع رزرو"} value={draftSearch} onChange={e => setDraftSearch(e.target.value)} /></div>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600 group-data-[theme=dark]/theme:text-slate-200">
          <span>انبار</span>
          <select className={fieldClass} value={draftWarehouse} onChange={e => setDraftWarehouse(e.target.value)}>
            <option value="">همه انبارها</option>
            {(data?.warehouses ?? []).map(w => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}
          </select>
        </label>
        {initialView === "availability" ? (
          <label className="space-y-1 text-xs font-semibold text-slate-600 group-data-[theme=dark]/theme:text-slate-200">
            <span>نوع کالا</span>
            <select className={fieldClass} value={draftType} onChange={e => setDraftType(e.target.value)}>
              {ITEM_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ) : (
          <div className="flex items-end"><p className="pb-2 text-xs text-slate-500">شامل فقط رزروهای فعال</p></div>
        )}
        <button type="submit" disabled={loading} className="h-11 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-60 md:col-span-4">اعمال فیلترها</button>
      </form>

      {error && <div role="alert" className="flex gap-2 rounded-xl border border-red-300/50 bg-red-50 p-4 text-sm text-red-800 group-data-[theme=dark]/theme:bg-red-500/10 group-data-[theme=dark]/theme:text-red-200"><AlertCircle size={18} aria-hidden="true" />{error}</div>}
      {initialView === "availability" && !!availability && !loading && !error && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className={cardClass}><p className="text-xs text-slate-500">کالاهای این صفحه</p><p className="mt-2 text-2xl font-black">{rows.length.toLocaleString("fa-IR")}</p></div>
          <div className={cardClass}><p className="text-xs text-slate-500">دارای مقدار نامطمئن در همین صفحه</p><p className="mt-2 text-2xl font-black text-amber-600">{uncertain.toLocaleString("fa-IR")}</p></div>
          <div className={cardClass}><p className="text-xs text-slate-500">رزرو بدون پوشش کافی در همین صفحه</p><p className="mt-2 text-2xl font-black text-red-600">{issues.toLocaleString("fa-IR")}</p></div>
        </div>
      )}

      <div className={`${cardClass} overflow-hidden p-0`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 group-data-[theme=dark]/theme:border-white/10">
          <h2 className="flex items-center gap-2 text-sm font-black"><PackageSearch size={18} aria-hidden="true" />{initialView === "availability" ? "گزارش موجودی" : "ردیابی رزروها"}</h2>
          <span className="text-xs text-slate-500">{loading ? "در حال دریافت..." : `${total.toLocaleString("fa-IR")} ردیف یافت شد`}</span>
        </div>
        {error ? <div className="p-6 text-sm opacity-75">گزارش جاری در دسترس نیست؛ دوباره تلاش کنید.</div> : loading ? <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 className="animate-spin" size={20} aria-hidden="true" /> در حال دریافت اطلاعات...</div> :
          initialView === "availability" ? (
            rows.length ? (
              <div><div className="space-y-2 p-3 lg:hidden">{rows.map(r=><article key={r.itemId} className="rounded-xl border border-slate-400/25 p-3"><h3 className="font-bold">{r.name}</h3><p className="text-xs opacity-70">{r.sku} / {UNITS[r.baseUnit]??r.baseUnit}</p><dl className="mt-3 grid grid-cols-2 gap-2 text-sm">{[["آزاد دفتری",r.freeVerified],["رزروشده",r.reserved],["کل ثبت‌شده",r.physical],["قابل‌اتکا",r.verified],["نامطمئن",r.uncertain],["محدود / قرنطینه",r.restricted]].map(([label,value])=><div key={label} className="rounded-lg border border-slate-400/20 p-2"><dt className="text-xs opacity-70">{label}</dt><dd className="font-bold tabular-nums">{pretty(value)}</dd></div>)}</dl>{isPositive(r.uncoveredReservation)?<p className="mt-2 text-sm text-red-600">رزرو بدون پوشش: {pretty(r.uncoveredReservation)}</p>:isPositive(r.uncertain)?<p className="mt-2 text-sm text-amber-600">نیاز به بررسی</p>:<p className="mt-2 text-xs opacity-75">بدون هشدار ثبت‌شده در این گزارش</p>}</article>)}</div><div className="hidden overflow-x-auto lg:block"><table className="min-w-[1000px] w-full text-right text-xs sm:text-sm">
                <thead className="bg-slate-50 text-slate-500 group-data-[theme=dark]/theme:bg-white/5"><tr>{["کالا", "کل ثبت‌شده", "قابل‌اتکای دفتری", "نامطمئن", "محدود/قرنطینه", "رزروشده", "آزادِ دفتری", "وضعیت"].map(x => <th key={x} className="whitespace-nowrap px-4 py-3 font-semibold">{x}</th>)}</tr></thead>
                <tbody className="divide-y divide-slate-100 group-data-[theme=dark]/theme:divide-white/10">
                  {rows.map(r => <tr key={r.itemId} className="hover:bg-slate-50/70 group-data-[theme=dark]/theme:hover:bg-white/5">
                    <td className="px-4 py-3"><div className="font-bold">{r.name}</div><div className="mt-1 text-xs text-slate-500" dir="ltr">{r.sku} | {UNITS[r.baseUnit] ?? r.baseUnit}</div></td>
                    {[r.physical, r.verified, r.uncertain, r.restricted, r.reserved, r.freeVerified].map((v,i) => <td key={i} className={`px-4 py-3 font-medium tabular-nums ${i === 2 && isPositive(v) ? "text-amber-600" : ""}`}>{pretty(v)}</td>)}
                    <td className="px-4 py-3">{isPositive(r.uncoveredReservation) ? <span className="inline-flex gap-1 whitespace-nowrap text-red-600"><AlertTriangle size={15} /> رزرو بدون پوشش: {pretty(r.uncoveredReservation)}</span> : isPositive(r.uncertain) ? <span className="whitespace-nowrap text-amber-600">نیاز به بررسی</span> : <span className="inline-flex items-center gap-1 whitespace-nowrap text-emerald-600"><CheckCircle2 size={15}/> بدون هشدار</span>}</td>
                  </tr>)}
                </tbody>
              </table></div></div>
            ) : <div className="py-14 text-center text-sm text-slate-500">کالایی با این فیلتر یافت نشد.</div>
          ) : (reservations?.reservations.length ? (
            <div><div className="space-y-2 p-3 lg:hidden">{reservations.reservations.map(r=><article key={r.id} className="rounded-xl border border-slate-400/25 p-3"><h3 className="font-bold">{r.item.name}</h3><p className="text-xs opacity-70">{r.item.sku}</p><p className="mt-2 text-lg font-bold">{pretty(r.quantity)} {UNITS[r.item.baseUnit]??r.item.baseUnit}</p><p className="text-sm">{r.location.warehouse.name} / {r.location.name}</p><p className="text-xs">بچ: {r.batchNumber??"بدون بچ"}</p><p className="text-xs">{r.referenceType==='SALES_ORDER_LINE'?'رزرو محصول آماده فروش':r.referenceType==='MATERIAL_KIT'?'رزرو کیت تولید':r.referenceType}</p><p dir="ltr" className="break-all text-xs">{r.referenceId}</p><p className="text-xs opacity-70">{new Intl.DateTimeFormat("fa-IR",{dateStyle:"short"}).format(new Date(r.createdAt))}</p></article>)}</div><div className="hidden overflow-x-auto lg:block"><table className="min-w-[850px] w-full text-right text-xs sm:text-sm">
              <thead className="bg-slate-50 text-slate-500 group-data-[theme=dark]/theme:bg-white/5"><tr>{["کالا", "مقدار رزرو", "انبار / محل", "بچ", "نوع مرجع", "شناسه مرجع", "تاریخ ثبت"].map(x => <th key={x} className="px-4 py-3 font-semibold">{x}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100 group-data-[theme=dark]/theme:divide-white/10">
                {reservations.reservations.map(r => <tr key={r.id} className="hover:bg-slate-50/70 group-data-[theme=dark]/theme:hover:bg-white/5">
                  <td className="px-4 py-3"><div className="font-bold">{r.item.name}</div><div className="text-xs text-slate-500" dir="ltr">{r.item.sku}</div></td>
                  <td className="px-4 py-3 tabular-nums">{pretty(r.quantity)} {UNITS[r.item.baseUnit] ?? r.item.baseUnit}</td>
                  <td className="px-4 py-3">{r.location.warehouse.name} / {r.location.name}</td>
                  <td className="px-4 py-3">{r.batchNumber ?? "بدون بچ"}</td>
                  <td className="px-4 py-3">{r.referenceType==='SALES_ORDER_LINE'?'رزرو محصول آماده فروش':r.referenceType==='MATERIAL_KIT'?'رزرو کیت تولید':r.referenceType}</td>
                  <td className="px-4 py-3" dir="ltr">{r.referenceId}</td>
                  <td className="px-4 py-3">{new Intl.DateTimeFormat("fa-IR", { dateStyle: "short" }).format(new Date(r.createdAt))}</td>
                </tr>)}
              </tbody>
            </table></div></div>
          ) : <div className="py-14 text-center text-sm text-slate-500">رزرو فعالی با این فیلتر یافت نشد.</div>)}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs group-data-[theme=dark]/theme:border-white/10">
          <span>صفحه {(data?.pagination.page ?? page).toLocaleString("fa-IR")} از {Math.max(1,data?.pagination.totalPages ?? 1).toLocaleString("fa-IR")}</span>
          <div className="flex gap-2">
            <button type="button" disabled={loading || page <= 1} onClick={()=>changePage(page-1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40 group-data-[theme=dark]/theme:border-white/10"><ChevronRight size={15}/> قبلی</button>
            <button type="button" disabled={loading || page >= (data?.pagination.totalPages ?? 0)} onClick={()=>changePage(page+1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40 group-data-[theme=dark]/theme:border-white/10">بعدی <ChevronLeft size={15}/></button>
          </div>
        </div>
      </div>
      <div className="flex items-start gap-2 text-xs leading-7 text-slate-500"><ClipboardList size={17} className="mt-1 shrink-0" aria-hidden="true" />این گزارش صرفاً خواندنی است. برای تغییر یا آزادسازی موجودی باید گردش تأییدشده جداگانه طراحی شود؛ نمایش عدد «آزادِ دفتری» مجوز فروش یا مصرف نیست.</div>
    </section>
  );
}
