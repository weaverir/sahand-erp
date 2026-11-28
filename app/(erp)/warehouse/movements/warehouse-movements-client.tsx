"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle, ArrowLeftRight, ChevronLeft, ChevronRight,
  Loader2, RefreshCw, Search,
} from "lucide-react";

type Warehouse = { id: string; code: string; name: string };
type Place = { code: string; name: string; warehouse: { code: string; name: string } };
type Movement = {
  id: string; movementType: string; status: string; quantity: string;
  referenceType: string | null; referenceId: string | null;
  description: string | null; postedAt: string | null; createdAt: string;
  item: { sku: string; name: string; baseUnit: string };
  batchNumber: string | null; source: Place | null; destination: Place | null;
};
type Report = {
  movements: Movement[]; warehouses: Warehouse[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  asOf: string;
};
type ApiEnvelope = { success: boolean; data?: Report; error?: string };

const typeLabels: Record<string, string> = {
  RECEIPT: "رسید", ISSUE: "حواله", TRANSFER: "انتقال", ADJUSTMENT: "اصلاح موجودی",
  PRODUCTION_CONSUMPTION: "مصرف تولید", PRODUCTION_OUTPUT: "خروجی تولید",
  SALES_SHIPMENT: "ارسال فروش", RETURN: "برگشت", REVERSAL: "برگشت سند",
};
const statusLabels: Record<string, string> = {
  DRAFT: "پیش‌نویس", POSTED: "قطعی", CANCELLED: "لغوشده",
};
const unitLabels: Record<string, string> = {
  PIECE: "عدد", METER: "متر", KILOGRAM: "کیلوگرم", GRAM: "گرم",
  LITER: "لیتر", BOX: "جعبه", ROLL: "رول", SET: "ست",
};
const inputStyle = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#10172e] group-data-[theme=dark]/theme:text-white";
const surfaceStyle = "rounded-2xl border border-slate-200/80 bg-white/80 p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80";
function prettyDecimal(value: string) {
  const negative = value.startsWith("-");
  const [whole, fraction] = (negative ? value.slice(1) : value).split(".");
  const integer = BigInt(whole || "0").toLocaleString("fa-IR");
  return `${negative ? "−" : ""}${integer}${fraction ? "٫" + fraction : ""}`;
}
function locationName(value: Place | null) {
  return value ? `${value.warehouse.name} / ${value.name}` : "—";
}
function shortDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}

export default function WarehouseMovementsClient() {
  const [draftSearch, setDraftSearch] = useState("");
  const [draftWarehouse, setDraftWarehouse] = useState("");
  const [draftType, setDraftType] = useState("");
  const [draftStatus, setDraftStatus] = useState("");
  const [filters, setFilters] = useState({ search: "", warehouseId: "", movementType: "", status: "" });
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<Report | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), limit: "20" });
    for (const [key, value] of Object.entries(filters)) {
      if (value) query.set(key, value);
    }
    fetch(`/api/warehouse/movements?${query}`, {
      credentials: "same-origin", cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const body = await response.json() as ApiEnvelope;
      if (!response.ok || !body.success || !body.data) {
        throw new Error(body.error || `خطای دریافت اطلاعات (${response.status})`);
      }
      return body.data;
    }).then(result => {
      if (!active) return;
      setData(result);
      setError("");
      setLoading(false);
    }).catch((caught: unknown) => {
      if (!active) return;
      setError(caught instanceof Error ? caught.message : "خطا در دریافت گردش انبار.");
      setData(null);
      setLoading(false);
    });
    return () => { active = false; controller.abort(); };
  }, [filters, page, reload]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftSearch.trim().length > 100) {
      setError("جست‌وجو نباید بیش از ۱۰۰ نویسه باشد.");
      return;
    }
    setLoading(true);
    setError("");
    setPage(1);
    setFilters({
      search: draftSearch.trim(), warehouseId: draftWarehouse,
      movementType: draftType, status: draftStatus,
    });
    setReload(x => x + 1);
  };
  const refresh = () => { setLoading(true); setReload(x => x + 1); };
  const changePage = (newPage: number) => { setLoading(true); setPage(newPage); };

  return (
    <section dir="rtl" className="space-y-5">
      <div className={`${surfaceStyle} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-black sm:text-2xl"><ArrowLeftRight size={24} /> گردش‌های انبار</h1>
            <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">
              سوابق واقعی ثبت‌شده در دفتر گردش کالا، همراه با نوع عملیات، وضعیت سند و محل مبدأ و مقصد.
            </p>
          </div>
          <button type="button" disabled={loading} onClick={refresh} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold disabled:opacity-50 group-data-[theme=dark]/theme:border-white/15">
            <RefreshCw size={16} /> تازه‌سازی
          </button>
        </div>
        <nav aria-label="مسیرهای انبار" className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 text-sm group-data-[theme=dark]/theme:border-white/10">
          <Link className="rounded-lg bg-slate-100 px-4 py-2 group-data-[theme=dark]/theme:bg-white/10" href="/warehouse">خانه انبار</Link>
          <Link className="rounded-lg bg-slate-100 px-4 py-2 group-data-[theme=dark]/theme:bg-white/10" href="/warehouse/stock">موجودی</Link>
          <Link className="rounded-lg bg-slate-100 px-4 py-2 group-data-[theme=dark]/theme:bg-white/10" href="/warehouse/reservations">رزروها</Link>
          <Link aria-current="page" className="rounded-lg bg-blue-600 px-4 py-2 font-bold text-white" href="/warehouse/movements">گردش‌ها</Link>
        </nav>
      </div>
      <p className="rounded-xl border border-amber-300/50 bg-amber-50/70 px-4 py-3 text-sm leading-7 text-amber-950 group-data-[theme=dark]/theme:border-amber-400/20 group-data-[theme=dark]/theme:bg-amber-400/10 group-data-[theme=dark]/theme:text-amber-100">
        این گزارش صرفاً خواندنی است. سند «پیش‌نویس» یا «لغوشده» نباید به‌عنوان گردش قطعی محسوب شود. زمان ثبت با زمان قطعی‌شدن سند یکسان نیست.
      </p>
      <form onSubmit={applyFilters} className={`${surfaceStyle} grid gap-3 md:grid-cols-2 xl:grid-cols-5`}>
        <label className="space-y-1 text-xs font-semibold xl:col-span-2"><span>جست‌وجوی کالا یا شناسه مرجع</span><div className="relative"><Search size={16} className="pointer-events-none absolute right-3 top-3 text-slate-400" /><input className={`${inputStyle} pr-9`} value={draftSearch} onChange={e=>setDraftSearch(e.target.value)} placeholder="کد کالا، نام یا سند" /></div></label>
        <label className="space-y-1 text-xs font-semibold"><span>انبار</span><select className={inputStyle} value={draftWarehouse} onChange={e=>setDraftWarehouse(e.target.value)}><option value="">همه انبارها</option>{data?.warehouses.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
        <label className="space-y-1 text-xs font-semibold"><span>نوع گردش</span><select className={inputStyle} value={draftType} onChange={e=>setDraftType(e.target.value)}><option value="">همه نوع‌ها</option>{Object.entries(typeLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="space-y-1 text-xs font-semibold"><span>وضعیت سند</span><select className={inputStyle} value={draftStatus} onChange={e=>setDraftStatus(e.target.value)}><option value="">همه وضعیت‌ها</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <button type="submit" disabled={loading} className="h-11 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white disabled:opacity-50 xl:col-span-5">اعمال فیلترها</button>
      </form>
      {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-300/60 bg-red-50 p-4 text-sm text-red-800 group-data-[theme=dark]/theme:bg-red-500/10 group-data-[theme=dark]/theme:text-red-200"><AlertCircle size={18}/>{error}</div>}
      <div className={`${surfaceStyle} overflow-hidden !p-0`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 group-data-[theme=dark]/theme:border-white/10">
          <div className="text-sm font-bold">سوابق گردش — {data?.pagination.total.toLocaleString("fa-IR") ?? "—"} رکورد</div>
          <div className="text-xs text-slate-500">زمان گزارش: {data ? shortDate(data.asOf) : "—"}</div>
        </div>
        {loading ? <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500"><Loader2 className="animate-spin" size={18}/> در حال دریافت گردش‌ها...</div>
        : data?.movements.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[1030px] text-right text-xs sm:text-sm">
            <thead className="bg-slate-50 text-slate-500 group-data-[theme=dark]/theme:bg-white/5"><tr>{["نوع / وضعیت", "کالا و بچ", "مقدار", "مبدأ", "مقصد", "مرجع", "ثبت / قطعی"].map(text=><th key={text} className="whitespace-nowrap px-4 py-3 font-semibold">{text}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100 group-data-[theme=dark]/theme:divide-white/10">{data.movements.map(row=><tr key={row.id} className="hover:bg-slate-50/80 group-data-[theme=dark]/theme:hover:bg-white/5">
              <td className="px-4 py-3"><div className="font-semibold">{typeLabels[row.movementType] ?? row.movementType}</div><span className={`mt-1 inline-flex rounded-md px-2 py-1 text-[11px] ${row.status === "POSTED" ? "bg-emerald-100 text-emerald-800" : row.status === "CANCELLED" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{statusLabels[row.status] ?? row.status}</span></td>
              <td className="px-4 py-3"><div className="font-semibold">{row.item.name}</div><div dir="ltr" className="mt-1 text-xs text-slate-500">{row.item.sku} {row.batchNumber ? `| ${row.batchNumber}` : ""}</div></td>
              <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{prettyDecimal(row.quantity)} {unitLabels[row.item.baseUnit] ?? row.item.baseUnit}</td>
              <td className="px-4 py-3">{locationName(row.source)}</td>
              <td className="px-4 py-3">{locationName(row.destination)}</td>
              <td className="px-4 py-3"><div>{row.referenceType ?? "—"}</div><div className="text-xs text-slate-500" dir="ltr">{row.referenceId ?? "—"}</div></td>
              <td className="whitespace-nowrap px-4 py-3 text-xs"><div>ثبت: {shortDate(row.createdAt)}</div><div className="mt-1">قطعی: {shortDate(row.postedAt)}</div></td>
            </tr>)}</tbody>
          </table></div>
        ) : <div className="py-14 text-center text-sm text-slate-500">گردشی با این فیلتر پیدا نشد.</div>}
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-4 text-xs group-data-[theme=dark]/theme:border-white/10">
          <span>صفحه {(data?.pagination.page ?? page).toLocaleString("fa-IR")} از {Math.max(1,data?.pagination.totalPages ?? 1).toLocaleString("fa-IR")}</span>
          <div className="flex gap-2">
            <button type="button" disabled={loading || page <= 1} onClick={()=>changePage(page-1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40 group-data-[theme=dark]/theme:border-white/15"><ChevronRight size={14}/> قبلی</button>
            <button type="button" disabled={loading || page >= (data?.pagination.totalPages ?? 0)} onClick={()=>changePage(page+1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40 group-data-[theme=dark]/theme:border-white/15">بعدی <ChevronLeft size={14}/></button>
          </div>
        </div>
      </div>
    </section>
  );
}
