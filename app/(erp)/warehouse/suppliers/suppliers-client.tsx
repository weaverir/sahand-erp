"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Building2, RefreshCw, Search, ShieldAlert } from "lucide-react";
import SupplierEditor, { type SupplierRecord } from "@/components/warehouse/supplier-editor";

type SupplierResult = { suppliers: SupplierRecord[]; page: number; pageSize: number; total: number };
const inputStyle = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/20 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";

async function fetchSuppliers(page: number, search: string, status: string) {
  const params = new URLSearchParams({ page: String(page), search, status });
  const response = await fetch(`/api/warehouse/suppliers?${params}`, { credentials: "same-origin", cache: "no-store" });
  const result = await response.json() as { success: boolean; data?: SupplierResult; error?: string };
  if (!response.ok || !result.success || !result.data) throw new Error(result.error || "دریافت تأمین‌کنندگان ناموفق بود.");
  return result.data;
}

export default function SuppliersClient() {
  const [result, setResult] = useState<SupplierResult | null>(null);
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const load = useCallback(() => fetchSuppliers(page, search, status).then(setResult), [page, search, status]);
  useEffect(() => {
    let canceled = false;
    void fetchSuppliers(page, search, status).then(data => { if (!canceled) setResult(data); })
      .catch(reason => { if (!canceled) setError(reason instanceof Error ? reason.message : "دریافت اطلاعات ناموفق بود."); });
    return () => { canceled = true; };
  }, [page, search, status]);
  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPage(1); setSearch(searchDraft.trim()); setError("");
  }
  function refresh() {
    setError("");
    void load().catch(reason => setError(reason instanceof Error ? reason.message : "بروزرسانی ناموفق بود."));
  }
  function saved(supplier: SupplierRecord) {
    setMessage(`تأمین‌کننده «${supplier.name}» ذخیره شد.`);
    refresh();
  }
  async function toggle(supplier: SupplierRecord) {
    if (updatingId) return;
    if (!supplier.isActive || window.confirm(`تأمین‌کننده «${supplier.name}» غیرفعال شود؟ دیگر در رسیدهای جدید قابل انتخاب نیست.`)) {
      setUpdatingId(supplier.id); setError(""); setMessage("");
      try {
        const response = await fetch(`/api/warehouse/suppliers/${encodeURIComponent(supplier.id)}`, {
          method: "PATCH", credentials: "same-origin", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !supplier.isActive, expectedUpdatedAt: supplier.updatedAt }),
        });
        const body = await response.json() as { success: boolean; error?: string };
        if (!response.ok || !body.success) throw new Error(body.error || "تغییر وضعیت ناموفق بود.");
        setMessage(supplier.isActive ? "تأمین‌کننده غیرفعال شد؛ سوابق قبلی حفظ شده‌اند." : "تأمین‌کننده دوباره فعال شد.");
        refresh();
      } catch (reason) { setError(reason instanceof Error ? reason.message : "تغییر وضعیت ناموفق بود."); }
      finally { setUpdatingId(null); }
    }
  }
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / 20));
  return <main dir="rtl" className="space-y-5">
    <header className="rounded-3xl border border-slate-200 bg-white/80 p-6 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <Link href="/warehouse" className="mb-3 inline-flex items-center gap-1.5 text-xs text-blue-600"><ArrowRight size={15}/> بازگشت به انبار</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="flex items-center gap-2 text-xl font-black text-slate-900 group-data-[theme=dark]/theme:text-white"><Building2/> تأمین‌کنندگان</h1><p className="mt-2 text-sm text-slate-600 group-data-[theme=dark]/theme:text-slate-300">تعریف و مدیریت طرف‌های تأمین مواد اولیه؛ قابل انتخاب در رسید انبار.</p></div>
        <SupplierEditor onSaved={saved} label="+ افزودن تأمین‌کننده"/>
      </div>
    </header>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
    {message && <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{message}</div>}
    <section className="rounded-3xl border border-slate-200 bg-white/80 p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <form onSubmit={applySearch} className="mb-4 flex flex-wrap items-end gap-2">
        <label className="min-w-[210px] flex-1"><span className="mb-1 block text-xs font-semibold">نام یا کد تأمین‌کننده</span><input className={inputStyle} maxLength={80} value={searchDraft} onChange={e => setSearchDraft(e.target.value)} placeholder="جست‌وجوی تأمین‌کننده..."/></label>
        <label className="min-w-[140px]"><span className="mb-1 block text-xs font-semibold">وضعیت</span><select className={inputStyle} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">همه</option><option value="active">فعال</option><option value="inactive">غیرفعال</option></select></label>
        <button type="submit" className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"><Search size={16}/> جست‌وجو</button>
        <button type="button" onClick={refresh} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm"><RefreshCw size={15}/> تازه‌سازی</button>
      </form>
      <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-right text-sm"><thead className="border-b border-slate-200 text-xs text-slate-500 group-data-[theme=dark]/theme:border-white/10"><tr><th className="px-3 py-3">کد</th><th className="px-3 py-3">نام تأمین‌کننده</th><th className="px-3 py-3">شماره تماس</th><th className="px-3 py-3">وضعیت</th><th className="px-3 py-3">عملیات</th></tr></thead><tbody>
        {(result?.suppliers ?? []).map(supplier => <tr key={supplier.id} className="border-b border-slate-200/70 last:border-0 group-data-[theme=dark]/theme:border-white/10"><td className="px-3 py-3 font-mono text-xs">{supplier.code}</td><td className="px-3 py-3 font-semibold">{supplier.name}</td><td className="px-3 py-3 text-xs" dir="ltr">{supplier.phone || "—"}</td><td className="px-3 py-3"><span className={`rounded-full px-2.5 py-1 text-xs ${supplier.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-700"}`}>{supplier.isActive ? "فعال" : "غیرفعال"}</span></td><td className="px-3 py-3"><div className="flex items-center gap-2"><SupplierEditor key={`${supplier.id}:${supplier.updatedAt}`} supplier={supplier} onSaved={saved}/><button type="button" disabled={updatingId !== null} onClick={() => void toggle(supplier)} className="rounded-xl border border-slate-300 px-3 py-2 text-xs disabled:opacity-40">{updatingId === supplier.id ? "در حال ثبت..." : supplier.isActive ? "غیرفعال‌کردن" : "فعال‌کردن"}</button></div></td></tr>)}
      </tbody></table></div>
      {result && result.total === 0 && <p className="py-8 text-center text-sm text-slate-500">تأمین‌کننده‌ای با این شرایط یافت نشد. از «افزودن تأمین‌کننده» استفاده کن.</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>{result ? `${result.total} تأمین‌کننده · صفحه ${result.page} از ${totalPages}` : "در حال دریافت اطلاعات..."}</span><div className="flex gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="rounded-lg border px-3 py-2 disabled:opacity-40">قبلی</button><button type="button" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-40">بعدی</button></div></div>
    </section>
    <p className="flex items-start gap-2 text-xs leading-6 text-amber-700"><ShieldAlert size={16} className="mt-1 shrink-0"/>حذف فیزیکی تأمین‌کننده انجام نمی‌شود تا سوابق رسیدها باقی بمانند. هنگام غیرفعال‌سازی، سیستم رسیدهای پیش‌نویس مربوط را بررسی می‌کند.</p>
  </main>;
}
