"use client";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, ClipboardCheck, RefreshCw, Search, ShieldCheck, ShieldX } from "lucide-react";

type QualityStatus = "PENDING" | "APPROVED" | "REJECTED";
type StockStatus = "AVAILABLE" | "QUARANTINE" | "BLOCKED";
type ReturnBatchRow = {
  batchId: string; batchNumber: string; qualityStatus: QualityStatus; updatedAt: string;
  returnId: string; orderNumber: string; kitSequence: number; receivedAt: string | null;
  itemSku: string; itemName: string; unit: string; quantity: string;
  locationName: string; balances: { quantity: string; status: StockStatus }[];
};
const surface = "rounded-2xl border border-slate-200 bg-white/85 p-4 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/85";
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
const statusLabel: Record<QualityStatus, string> = { PENDING: "در انتظار بازرسی", APPROVED: "تأیید کیفی", REJECTED: "رد کیفی" };
const stockLabel: Record<StockStatus, string> = { QUARANTINE: "قرنطینه", AVAILABLE: "آزادشده کیفی", BLOCKED: "مسدود" };

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", credentials: "same-origin", ...options });
  const body = await response.json() as { success: boolean; data: T; error?: string };
  if (!response.ok || !body.success) throw new Error(body.error || `خطای ارتباط با سرور (${response.status})`);
  return body.data;
}

export default function ReturnedQualityClient({ canDecide }: { canDecide: boolean }) {
  const [rows, setRows] = useState<ReturnBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"ALL" | QualityStatus>("PENDING");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let cancelled = false;
    void api<{ batches: ReturnBatchRow[] }>("/api/warehouse/quality/returns")
      .then(data => { if (!cancelled) setRows(data.batches); })
      .catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : "خطا در دریافت مواد برگشتی."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  async function reload() {
    setLoading(true); setError("");
    try { setRows((await api<{ batches: ReturnBatchRow[] }>("/api/warehouse/quality/returns")).batches); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "خطا در به‌روزرسانی اطلاعات."); }
    finally { setLoading(false); }
  }

  const visible = useMemo(() => rows.filter(row => {
    if (status !== "ALL" && status !== row.qualityStatus) return false;
    const q = query.trim().toLocaleLowerCase("fa");
    return !q || [row.orderNumber, row.batchNumber, row.itemSku, row.itemName]
      .some(text => text.toLocaleLowerCase("fa").includes(q));
  }), [rows, status, query]);
  const selected = rows.find(row => row.batchId === selectedId && row.qualityStatus === "PENDING");
  const pending = rows.filter(row => row.qualityStatus === "PENDING").length;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canDecide || !selected || busyId || note.trim().length < 8) return;
    const currentId = selected.batchId;
    if (!window.confirm(decision === "APPROVED"
      ? "کیفیت کل بچ برگشتی تأیید شود؟ موجودی به حالت آزادشده کیفی می‌رود؛ برای مواد متری و وزنی همچنان اندازه‌گیری معتبر ضروری است."
      : "کل بچ برگشتی از نظر کیفی رد و موجودی آن مسدود شود؟")) return;
    setBusyId(currentId); setError(""); setNotice("");
    try {
      const result = await api<{ stockStatus: StockStatus }>(`/api/warehouse/quality/returns/${encodeURIComponent(currentId)}/decision`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, note }),
      });
      // Do not offer resubmission after a successful write, even if refreshing fails.
      setRows(old => old.map(row => row.batchId === currentId ? {
        ...row, qualityStatus: decision,
        balances: row.balances.map(b => ({ ...b, status: result.stockStatus })),
      } : row));
      setSelectedId(null); setNote("");
      setNotice(`نتیجه بازرسی ثبت شد: ${stockLabel[result.stockStatus]}.`);
      try { setRows((await api<{ batches: ReturnBatchRow[] }>("/api/warehouse/quality/returns")).batches); }
      catch { setNotice("نتیجه قطعی ثبت شده، اما تازه‌سازی فهرست ناموفق بود؛ تصمیم را دوباره ارسال نکنید."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "ثبت نتیجه ناموفق بود."); }
    finally { setBusyId(null); }
  }

  return <section dir="rtl" className="mx-auto max-w-6xl space-y-5 px-3 py-6 text-slate-900 group-data-[theme=dark]/theme:text-white sm:px-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-bold">کنترل کیفیت مواد برگشتی از خط تولید</h2>
        <p className="mt-2 text-sm text-slate-500">هر بچ برگشتی با سند دریافت و گردش انبار تطبیق می‌شود؛ نتیجه فقط برای همان بچ ثبت می‌شود.</p></div>
      <button type="button" onClick={() => void reload()} disabled={loading || !!busyId} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm disabled:opacity-40"><RefreshCw size={16}/> به‌روزرسانی</button>
    </header>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={surface}><p className="text-xs text-slate-500">بچ‌های برگشتی در فهرست</p><p className="mt-1 text-2xl font-bold">{rows.length}</p></div>
      <div className={surface}><p className="text-xs text-slate-500">در انتظار بازرسی</p><p className="mt-1 text-2xl font-bold text-amber-600">{pending}</p></div>
      <div className={surface}><p className="text-xs text-slate-500">تعیین تکلیف شده</p><p className="mt-1 text-2xl font-bold">{rows.length - pending}</p></div>
    </div>
    <div className="flex gap-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-xs leading-6 text-amber-900 group-data-[theme=dark]/theme:bg-amber-500/10 group-data-[theme=dark]/theme:text-amber-200">
      <AlertTriangle className="mt-1 shrink-0" size={16}/>
      <span>تأیید کیفیت، متر یا وزن مواد برگشتی را تأیید نمی‌کند؛ برای تخصیص مجدد آن‌ها باید گواهی اندازه‌گیری مستقل ثبت شود. این فهرست فقط ۸۰ سند دریافت‌شده اخیر را شامل می‌شود. بازرس کیفیت باید از درخواست‌کننده و دریافت‌کننده انبار متفاوت باشد.</span>
    </div>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    <div className={surface}>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative min-w-48 flex-1"><Search className="absolute right-3 top-3 text-slate-400" size={16}/><input className={`${field} pr-9`} value={query} onChange={event => setQuery(event.target.value)} placeholder="جست‌وجوی دستور تولید، کالا و بچ برگشتی"/></label>
        <select className={`${field} max-w-52`} value={status} onChange={event => setStatus(event.target.value as "ALL" | QualityStatus)} aria-label="فیلتر وضعیت کنترل کیفیت برگشتی">
          <option value="PENDING">در انتظار بازرسی</option><option value="APPROVED">تأییدشده</option><option value="REJECTED">ردشده</option><option value="ALL">همه</option>
        </select>
      </div>
      {!canDecide && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">فقط اجازه مشاهده داری؛ ثبت تصمیم نیازمند مجوز سراسری تأیید رسید انبار است.</p>}
      {loading ? <p className="py-8 text-center text-sm text-slate-500">در حال دریافت…</p> : visible.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">بچ برگشتی مطابق فیلتر پیدا نشد.</p> :
        <div className="space-y-3">{visible.map(row => <article key={row.batchId} className="rounded-xl border border-slate-200/90 p-4 group-data-[theme=dark]/theme:border-white/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="font-semibold">{row.itemName} <span className="text-xs text-slate-500">({row.itemSku})</span></p>
              <p className="mt-1 text-xs text-slate-500">دستور {row.orderNumber} · کیت {row.kitSequence} · بچ جدید {row.batchNumber}</p></div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.qualityStatus === "PENDING" ? "bg-amber-100 text-amber-900" : row.qualityStatus === "APPROVED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{statusLabel[row.qualityStatus]}</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 group-data-[theme=dark]/theme:text-slate-300">
            <p><strong>{row.quantity} {row.unit}</strong><span className="mr-3">{row.locationName} · {row.balances.map(b => `${stockLabel[b.status]}: ${b.quantity}`).join(" | ") || "موجودی یافت نشد"}</span></p>
            {row.qualityStatus === "PENDING" && canDecide && <button type="button" disabled={!!busyId} onClick={() => { setSelectedId(row.batchId); setNote(""); setDecision("APPROVED"); }} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50"><ClipboardCheck size={15}/> ثبت بازرسی</button>}
          </div>
        </article>)}</div>}
    </div>
    {selected && canDecide && <section className={surface}>
      <h3 className="mb-3 font-bold">نتیجه بازرسی بچ برگشتی {selected.batchNumber}</h3>
      <p className="mb-3 text-xs text-slate-500">{selected.itemName} · {selected.quantity} {selected.unit} · دستور {selected.orderNumber}</p>
      <form onSubmit={event => void submit(event)} className="space-y-3">
        <fieldset className="space-y-3" disabled={!!busyId}>
          <div className="flex flex-wrap gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm"><input type="radio" checked={decision === "APPROVED"} onChange={() => setDecision("APPROVED")}/><ShieldCheck size={16} className="text-emerald-600"/> تأیید کیفیت کل بچ</label>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2 text-sm"><input type="radio" checked={decision === "REJECTED"} onChange={() => setDecision("REJECTED")}/><ShieldX size={16} className="text-red-600"/> رد کیفیت کل بچ</label>
          </div>
          <label className="block text-sm font-semibold">شرح بازرسی، معیار کنترل و علت نتیجه<textarea className={`${field} mt-2 min-h-28`} value={note} onChange={event => setNote(event.target.value)} maxLength={500} placeholder="شرح بازرسی حداقل ۸ نویسه" required/></label>
          <div className="flex gap-2"><button type="submit" disabled={note.trim().length < 8 || !!busyId} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{busyId ? "در حال ثبت…" : "ثبت قطعی نتیجه"}</button><button type="button" className="rounded-xl border px-4 py-2 text-sm" onClick={() => setSelectedId(null)}>انصراف</button></div>
        </fieldset>
      </form>
    </section>}
  </section>;
}
