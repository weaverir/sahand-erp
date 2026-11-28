"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, ClipboardCheck, RefreshCw, Search, ShieldCheck, ShieldX } from "lucide-react";

type QualityStatus = "PENDING" | "APPROVED" | "REJECTED";
type StockStatus = "AVAILABLE" | "QUARANTINE" | "BLOCKED";
type QualityRow = {
  batchId: string; batchNumber: string; qualityStatus: QualityStatus; updatedAt: string;
  receiptNumber: string; receiptDate: string; supplierName: string; supplierCode: string;
  itemSku: string; itemName: string; unit: string; quantity: string;
  balances: { quantity: string; status: StockStatus; locationName: string }[];
};
const surface = "rounded-2xl border border-slate-200 bg-white/85 p-4 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/85";
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
const qualityLabels: Record<QualityStatus, string> = { PENDING: "در انتظار کنترل", APPROVED: "تأیید کیفی", REJECTED: "رد کیفی" };
const stockLabels: Record<StockStatus, string> = { AVAILABLE: "آزادشده کیفی", QUARANTINE: "قرنطینه", BLOCKED: "مسدود" };

async function callApi<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...options });
  const body = await response.json() as { success: boolean; data: T; error?: string };
  if (!response.ok || !body.success) throw new Error(body.error || `خطای دریافت (${response.status})`);
  return body.data;
}

export default function QualityInspectionClient({ canDecide }: { canDecide: boolean }) {
  const [rows, setRows] = useState<QualityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | QualityStatus>("PENDING");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [note, setNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    void callApi<{ batches: QualityRow[] }>("/api/warehouse/quality")
      .then(data => { if (!cancelled) setRows(data.batches); })
      .catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "دریافت اطلاعات ناموفق بود."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function refresh() {
    setError("");
    setLoading(true);
    try { setRows((await callApi<{ batches: QualityRow[] }>("/api/warehouse/quality")).batches); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "به‌روزرسانی ناموفق بود."); }
    finally { setLoading(false); }
  }

  const visible = useMemo(() => rows.filter(row => {
    if (status !== "ALL" && status !== row.qualityStatus) return false;
    const search = query.trim().toLocaleLowerCase("fa");
    return !search || [row.receiptNumber, row.batchNumber, row.itemSku, row.itemName, row.supplierName]
      .some(value => value.toLocaleLowerCase("fa").includes(search));
  }), [rows, query, status]);
  const pending = rows.filter(row => row.qualityStatus === "PENDING").length;
  const selected = rows.find(row => row.batchId === selectedId && row.qualityStatus === "PENDING");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDecide || !selected || busyId || note.trim().length < 8) return;
    const confirmText = decision === "APPROVED"
      ? "کیفیت کل بچ تأیید شود؟ موجودی از قرنطینه به وضعیت آزادشده منتقل می‌شود؛ برای مواد متری همچنان تأیید اندازه‌گیری لازم است."
      : "کل بچ از نظر کیفی رد شود؟ موجودی در وضعیت مسدود قرار می‌گیرد و تحویل به تولید ممنوع خواهد بود.";
    if (!window.confirm(confirmText)) return;
    setBusyId(selected.batchId); setError(""); setMessage("");
    try {
      const result = await callApi<{ stockStatus: StockStatus }>(`/api/warehouse/quality/${encodeURIComponent(selected.batchId)}/decision`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, note }),
      });
      // A successful POST is final even if the subsequent list refresh fails.
      setSelectedId(null); setNote("");
      setRows(current => current.map(row => row.batchId === selected.batchId
        ? { ...row, qualityStatus: decision,
            balances: row.balances.map(balance => ({ ...balance, status: result.stockStatus })) }
        : row));
      setMessage(`نتیجه کنترل کیفیت ثبت شد: ${stockLabels[result.stockStatus]}.`);
      try {
        const data = await callApi<{ batches: QualityRow[] }>("/api/warehouse/quality");
        setRows(data.batches);
      } catch {
        setMessage(`تصمیم کیفیت با موفقیت ثبت شد (${stockLabels[result.stockStatus]})؛ تازه‌سازی فهرست ناموفق بود. برای مشاهده آخرین وضعیت، دکمه به‌روزرسانی را بزنید.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "ثبت نتیجه ناموفق بود.");
    } finally { setBusyId(null); }
  }

  return <main dir="rtl" className="mx-auto max-w-6xl space-y-5 px-3 py-6 text-slate-900 group-data-[theme=dark]/theme:text-white sm:px-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><Link href="/warehouse" className="mb-2 inline-flex items-center gap-1 text-xs text-blue-600"><ArrowRight size={14}/> انبار</Link>
        <h1 className="text-2xl font-extrabold">کنترل کیفیت مواد ورودی</h1>
        <p className="mt-2 text-sm text-slate-500 group-data-[theme=dark]/theme:text-slate-300">تصمیم برای کل بچ ثبت می‌شود و قرنطینه فقط پس از تأیید مجاز آزاد خواهد شد.</p></div>
      <button type="button" onClick={() => void refresh()} disabled={loading || !!busyId} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm disabled:opacity-40"><RefreshCw size={16}/> به‌روزرسانی</button>
    </header>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={surface}><p className="text-xs text-slate-500">بچ‌های رسیدشده در فهرست</p><p className="mt-1 text-2xl font-bold">{rows.length}</p></div>
      <div className={surface}><p className="text-xs text-slate-500">در انتظار کنترل</p><p className="mt-1 text-2xl font-bold text-amber-600">{pending}</p></div>
      <div className={surface}><p className="text-xs text-slate-500">بچ‌های تصمیم‌گیری‌شده</p><p className="mt-1 text-2xl font-bold">{rows.length - pending}</p></div>
    </div>
    <div className="flex items-start gap-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-xs leading-6 text-amber-900 group-data-[theme=dark]/theme:bg-amber-500/10 group-data-[theme=dark]/theme:text-amber-200"><AlertTriangle className="mt-1 shrink-0" size={16}/><span>تأیید کیفیت به معنی تأیید متراژ رول یا وزن واقعی نیست. مواد متری تا زمان ثبت سند اندازه‌گیری معتبر برای رزرو قطعی و تحویل تولید قابل اتکا نیستند. فهرست این صفحه محدود به ۴۰ رسید نهایی اخیر است.</span></div>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}
    <section className={surface}>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-48 flex-1"><Search size={16} className="absolute right-3 top-3 text-slate-400"/>
          <input className={`${field} pr-9`} value={query} onChange={event => setQuery(event.target.value)} placeholder="جست‌وجوی کالا، شماره رسید، بچ یا تأمین‌کننده"/></label>
        <select className={`${field} max-w-52`} value={status} onChange={event => setStatus(event.target.value as "ALL" | QualityStatus)} aria-label="فیلتر نتیجه کنترل کیفیت">
          <option value="PENDING">در انتظار کنترل</option><option value="APPROVED">تأییدشده</option><option value="REJECTED">ردشده</option><option value="ALL">همه</option>
        </select>
      </div>
      {!canDecide && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">دسترسی مشاهده داری، اما تصمیم کیفیت نیازمند مجوز سراسری warehouse.goods_receipt.approve است.</p>}
      {loading ? <p className="py-8 text-center text-sm text-slate-500">در حال دریافت اطلاعات…</p> : visible.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">بچی با این شرایط پیدا نشد.</p> :
        <div className="space-y-3">{visible.map(row => <article key={row.batchId} className="rounded-xl border border-slate-200/90 p-4 group-data-[theme=dark]/theme:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-semibold">{row.itemName} <span className="text-xs text-slate-500">({row.itemSku})</span></p>
              <p className="mt-1 text-xs text-slate-500">رسید {row.receiptNumber} · بچ {row.batchNumber} · {row.supplierName}</p></div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.qualityStatus === "PENDING" ? "bg-amber-100 text-amber-900" : row.qualityStatus === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{qualityLabels[row.qualityStatus]}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 group-data-[theme=dark]/theme:text-slate-300">
            <div><strong>{row.quantity} {row.unit}</strong><span className="mr-3">{row.balances.map(b => `${stockLabels[b.status]}: ${b.quantity} — ${b.locationName}`).join(" | ") || "مانده‌ای یافت نشد"}</span></div>
            {row.qualityStatus === "PENDING" && canDecide && <button type="button" disabled={!!busyId} onClick={() => {setSelectedId(row.batchId);setNote("");setDecision("APPROVED");}} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"><ClipboardCheck size={15}/> ثبت نتیجه بازرسی</button>}
          </div>
        </article>)}</div>}
    </section>
    {selected && canDecide && <section className={surface}>
      <h2 className="mb-3 text-base font-bold">نتیجه کنترل کیفیت بچ {selected.batchNumber}</h2>
      <p className="mb-3 text-xs text-slate-500">{selected.itemName} — {selected.quantity} {selected.unit} — رسید {selected.receiptNumber}</p>
      <form className="space-y-3" onSubmit={event => void submit(event)}>
        <fieldset disabled={!!busyId} className="space-y-3">
          <div className="flex flex-wrap gap-3"><label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm"><input type="radio" checked={decision === "APPROVED"} onChange={() => setDecision("APPROVED")}/><ShieldCheck size={16} className="text-emerald-600"/> تأیید کل بچ</label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm"><input type="radio" checked={decision === "REJECTED"} onChange={() => setDecision("REJECTED")}/><ShieldX size={16} className="text-red-600"/> رد کل بچ</label></div>
          <label className="block text-sm font-semibold">شرح نتیجه آزمایش یا علت رد
            <textarea className={`${field} mt-2 min-h-28`} value={note} maxLength={500} onChange={event => setNote(event.target.value)} placeholder="نتیجه بازرسی، معیار کنترل و علت تصمیم را بنویسید (حداقل ۸ نویسه)." required/>
          </label>
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={note.trim().length < 8 || !!busyId} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busyId ? "در حال ثبت…" : "ثبت قطعی نتیجه"}</button>
            <button type="button" onClick={() => setSelectedId(null)} className="rounded-xl border px-4 py-2 text-sm">انصراف</button></div>
        </fieldset>
      </form>
    </section>}
  </main>;
}
