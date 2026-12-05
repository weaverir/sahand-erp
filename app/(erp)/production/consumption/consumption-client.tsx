"use client";
import { CountDistribution, productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { materialReportLabel, operatorUnit } from "@/modules/production/operator-workspace-view";
import { matchesResourceSearch } from "@/modules/production/resource-workspace-view";
import { AlertTriangle, ArrowRight, ClipboardCheck, Factory, RefreshCcw, ShieldCheck } from "lucide-react";

type UseLine = { kitLineId: string; consumedQuantity: string; scrapQuantity: string; observedRemaining: string };
type MaterialLine = { kitLineId: string; itemName: string; itemSku: string; batchNumber: string; unit: string; totalAllocated: string; remainingBefore: string };
type Report = { balanced: boolean; reconciliation: {kitLineId: string; expectedRemaining: string; observedRemaining: string; difference: string; balanced: boolean}[]; id: string; revision: number; status: "SUBMITTED" | "VERIFIED" | "REJECTED"; notes: string; reviewNotes: string | null; lines: UseLine[]; reportedByUserId: string };
type Handoff = {
  id: string; status: string; sequence: number; orderNumber: string; kitSequence: number;
  machineName: string; operationName: string; operatorId: string; operatorName: string; supervisorId: string;
  availableLines: MaterialLine[]; report: Report | null; goodQuantity: string | null; outputUnit: string;
};
type Throughput = { assignmentId: string; operatorName: string; machineName: string; verifiedStageCount: number;
  eligibleMinutes: number; excludedTechnicalMinutes: number; totalGood: string | null; unit: string | null;
  piecesPerEligibleHour: number | null; reason: string | null };
type Overview = { handoffs: Handoff[]; throughput: Throughput[]; page: number; totalPages: number; total: number };
type Envelope<T> = { success: boolean; data: T; error?: string };
const panel = "p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const input = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const primary = "rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 min-h-11 max-w-full transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
const statusText: Record<string, string> = { OFFERED: "منتظر دریافت", ACCEPTED: "در حال تولید", SUBMITTED: "در انتظار تأیید خروجی", VERIFIED: "خروجی تأییدشده", REJECTED: "گزارش ردشده" };
async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(url, { method, credentials: "same-origin", cache: "no-store", headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await r.json() as Envelope<T>;
  if (!r.ok || !json.success) throw new Error(json.error ?? "عملیات ناموفق بود.");
  return json.data;
}
function freshLines(rows: MaterialLine[]): UseLine[] { return rows.map(row => ({ kitLineId: row.kitLineId, consumedQuantity: "0", scrapQuantity: "0", observedRemaining: row.remainingBefore })); }

export default function ConsumptionClient({ currentUserId, canApprove }: { currentUserId: string; canApprove: boolean }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<UseLine[]>([]);
  const [notes, setNotes] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try { setOverview(await api<Overview>(`/api/production/consumption/reports?page=${page}`)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "گزارش دریافت نشد."); }
    finally { setLoading(false); }
  }, [page]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const [search, setSearch] = useState("");
  const [reportFilter, setReportFilter] = useState("ALL");
  const visible = (overview?.handoffs ?? []).filter(h => (reportFilter === "ALL" || (h.report?.status ?? "NONE") === reportFilter) && matchesResourceSearch(search,h.orderNumber,String(h.kitSequence),h.operationName,h.machineName,h.operatorName));
  const selected = useMemo(() => overview?.handoffs.find(h => h.id === selectedId) ?? null, [overview, selectedId]);
  function choose(h: Handoff) {
    if (busy || loading) return;
    setSelectedId(h.id); setNotes(""); setReviewNote(""); setDraft(freshLines(h.availableLines));
    setError(""); setNotice("");
  }
  function updateLine(id: string, key: "consumedQuantity" | "scrapQuantity" | "observedRemaining", value: string) {
    setDraft(previous => previous.map(line => line.kitLineId === id ? { ...line, [key]: value } : line));
  }
  async function perform<T>(url: string, body: unknown) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await api<T>(url, "POST", body); setSelectedId(""); setDraft([]); setNotice("عملیات ثبت شد. برای گزارش جدید، پس از تازه‌سازی دوباره ایستگاه را انتخاب کن."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "عملیات ناموفق بود. پیش از تلاش مجدد، وضعیت گزارش را بررسی کن."); }
    finally { setBusy(false); }
  }
  const canSubmit = selected && selected.operatorId === currentUserId && ["SUBMITTED", "VERIFIED"].includes(selected.status) && (!selected.report || selected.report.status === "REJECTED");
  const canReview = selected && canApprove && selected.supervisorId === currentUserId && selected.report?.status === "SUBMITTED";
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <section className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link href="/production" className="inline-flex items-center gap-1 text-xs text-blue-100"><ArrowRight size={15}/> مرکز تولید</Link>
      <h1 className="mt-3 flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><Factory size={23}/> مصرف مواد و مغایرت هر ایستگاه</h1>
      <p className="mt-2 text-sm leading-7 text-blue-100">هر گزارش به ردیف‌های واقعی کیت و QR همان ایستگاه متصل است. قبل از تحویل کیت به ایستگاه بعد، مصرف، ضایعات و مانده این مرحله باید تأیید شوند. ثبت مصرف موجودی انبار را تغییر نمی‌دهد.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs min-w-0"><Link className="rounded-lg border px-3 py-2 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30" href="/production/stations/scan">بازگشت به اسکن پک</Link><Link className="rounded-lg border px-3 py-2 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30" href="/production/shifts">توقف و تخصیص اپراتورها</Link><button className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30" disabled={loading || busy} onClick={() => void load()}><RefreshCcw size={14}/> تازه‌سازی</button></div>
    </section>
    {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 group-data-[theme=dark]/theme:bg-red-950/40 p-3 text-sm text-red-800 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 group-data-[theme=dark]/theme:bg-emerald-950/40 p-3 text-sm text-emerald-800 group-data-[theme=dark]/theme:text-emerald-300">{notice}</p>}
    {overview&&<details className={panel}><summary className="cursor-pointer font-bold">خلاصه گزارش‌های صفحه فعلی</summary><div className="mt-3"><CountDistribution title="وضعیت گزارش مصرف در این صفحه" description="فقط ایستگاه‌های صفحه فعلی؛ وضعیت گزارش مصرف، نه وضعیت کل سفارش." segments={[{label:"فاقد گزارش",count:overview.handoffs.filter(r=>!r.report).length,tone:"slate"},{label:"منتظر تأیید",count:overview.handoffs.filter(r=>r.report?.status==="SUBMITTED").length,tone:"amber"},{label:"تأییدشده",count:overview.handoffs.filter(r=>r.report?.status==="VERIFIED").length,tone:"teal"},{label:"ردشده",count:overview.handoffs.filter(r=>r.report?.status==="REJECTED").length,tone:"rose"}]}/></div></details>}
    <div className="grid gap-5 lg:grid-cols-[minmax(270px,1fr)_minmax(0,2fr)] min-w-0">
      <section className={panel}>
        <h2 className="mb-3 font-bold leading-7 [overflow-wrap:anywhere]">ایستگاه‌ها و گزارش‌ها</h2>
        <div className="mb-3 grid gap-2"><label className="text-sm">جست‌وجو در همین صفحه<input className={input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="شماره سفارش، پک یا ایستگاه"/></label><label className="text-sm">وضعیت گزارش<select className={input} value={reportFilter} onChange={e=>setReportFilter(e.target.value)}><option value="ALL">همه</option><option value="NONE">بدون گزارش</option><option value="SUBMITTED">منتظر تأیید</option><option value="VERIFIED">تأییدشده</option><option value="REJECTED">نیازمند اصلاح</option></select></label></div>
        {overview && overview.handoffs.length>0 && !visible.length && <p className="text-sm text-[var(--prd-muted)]">در صفحه فعلی نتیجه‌ای یافت نشد؛ فیلتر را تغییر بده یا صفحه بعد را بررسی کن.</p>}
        <div className="max-h-[670px] space-y-2 overflow-auto min-w-0 max-w-full rounded-xl">
          {loading && !overview && <p className="text-sm text-[var(--prd-muted)]">در حال دریافت اطلاعات...</p>}
          {overview && !overview.handoffs.length && <p className="text-sm text-[var(--prd-muted)]">هنوز تحویل ایستگاهی ثبت نشده است.</p>}
          {visible.map(h => <button type="button" key={h.id} disabled={busy || loading} aria-pressed={selectedId===h.id} onClick={() => choose(h)} className={`w-full rounded-xl border p-3 text-right text-sm transition ${selectedId === h.id ? "border-blue-500 bg-[var(--prd-soft)] text-[var(--prd-text)]" : "border-[var(--prd-border)] hover:border-blue-300"}`}>
            <strong>{h.orderNumber} / کیت {h.kitSequence}</strong><p className="mt-1">مرحله {h.sequence} — {h.operationName}</p>
            <p className="mt-1 text-xs">{h.machineName} / {h.operatorName}</p>
            <p className="mt-2 text-xs">{statusText[h.status] ?? h.status} · {h.report ? `گزارش ${materialReportLabel(h.report.status)} (نسخه ${h.report.revision})` : "بدون گزارش مصرف"}</p>
          </button>)}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2 text-xs min-w-0"><button className="rounded-lg border px-3 py-2 disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" disabled={loading || busy || page === 1} onClick={() => { setPage(x => Math.max(1, x - 1)); setSelectedId(""); }}>صفحه قبل</button><span>صفحه {page} از {overview?.totalPages ?? 1} · {overview?.total ?? 0} تحویل</span><button className="rounded-lg border px-3 py-2 disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" disabled={loading || busy || page >= (overview?.totalPages ?? 1)} onClick={() => { setPage(x => x + 1); setSelectedId(""); }}>صفحه بعد</button></div>
      </section>
      <section className={panel}>
        {!selected ? <div className="py-14 text-center text-sm text-[var(--prd-muted)] min-w-0">برای ثبت یا بررسی مصرف، یکی از ایستگاه‌ها را انتخاب کن.</div> : <>
          <h2 className="text-lg font-bold leading-7 [overflow-wrap:anywhere]">{selected.operationName} — کیت {selected.kitSequence}</h2>
          <p className="mt-2 text-xs text-[var(--prd-muted)]">شناسه ثبت ایستگاه: <code className="break-all">{selected.id}</code> · خروجی سالم: {selected.goodQuantity ?? "—"} {selected.outputUnit}</p>
          <p className="mt-2 text-sm text-[var(--prd-muted)]">برای هر ماده، مصرف، ضایعات و مانده شمارش‌شده را جداگانه بررسی کن.</p>
          <div className="mt-4 grid gap-3">{selected.availableLines.map(row => {
            const edited = draft.find(x => x.kitLineId === row.kitLineId);
            const history = selected.report?.lines.find(x => x.kitLineId === row.kitLineId);
            const current = canSubmit ? edited : history;
            const labels = {consumedQuantity:"مصرف واقعی",scrapQuantity:"ضایعات",observedRemaining:"مانده شمارش‌شده"} as const;
            return <article key={row.kitLineId} className="min-w-0 rounded-xl border border-[var(--prd-border)] p-3 sm:p-4">
              <h3 className="font-bold">{row.itemName}</h3><p className="text-xs text-[var(--prd-muted)]">{row.itemSku} · بچ {row.batchNumber} · واحد {operatorUnit(row.unit)}</p>
              <div className="my-3 grid grid-cols-2 gap-2 text-sm"><div className="rounded-lg bg-[var(--prd-soft)] p-2"><p className="text-xs">سهم BOM با پرت</p><b>{row.totalAllocated}</b></div><div className="rounded-lg bg-[var(--prd-soft)] p-2"><p className="text-xs">مانده قبل</p><b>{row.remainingBefore}</b></div></div>
              <div className="grid gap-3 sm:grid-cols-3">{(["consumedQuantity", "scrapQuantity", "observedRemaining"] as const).map(key=><label key={key} className="grid min-w-0 gap-1 text-sm">{labels[key]} ({operatorUnit(row.unit)}){canSubmit?<input inputMode="decimal" aria-label={`${labels[key]} ${row.itemName}`} disabled={busy || loading} className={input} value={edited?.[key] ?? "0"} onChange={e=>updateLine(row.kitLineId,key,e.target.value)}/>:<span className="font-bold">{current?.[key] ?? "—"}</span>}</label>)}</div>
            </article>;
          })}</div>
          {canSubmit && <div className="mt-4 space-y-3 min-w-0"><p className="flex items-center gap-2 text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300"><AlertTriangle size={16}/> مانده اولیه یک پیشنهاد محاسباتی است؛ حتماً مقدار فیزیکی شمارش‌شده را ثبت کن. مغایرت ثبت می‌شود اما قابل تأیید نهایی نیست.</p><textarea rows={2} className={input} placeholder="شرح مصرف؛ برای ضایعات یا مغایرت توضیح الزامی است" value={notes} onChange={e => setNotes(e.target.value)}/><button type="button" className={primary} disabled={busy || loading || draft.length !== selected.availableLines.length} onClick={() => void perform("/api/production/consumption/reports", { handoffId: selected.id, lines: draft, notes })}>ثبت گزارش مصرف اپراتور</button></div>}
          {selected.report && <div className="mt-5 rounded-xl border p-3 text-sm border-[var(--prd-border)] min-w-0"><p className="font-semibold">آخرین گزارش: {materialReportLabel(selected.report.status)} — نسخه {selected.report.revision}</p>
            <p className={`mt-2 text-xs ${selected.report.balanced ? "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" : "text-red-700 group-data-[theme=dark]/theme:text-red-300"}`}>{selected.report.balanced ? "مانده‌های این گزارش با مصرف‌های تأییدشده قبلی تطبیق دارند." : "مغایرت شمارش فیزیکی وجود دارد؛ تأیید نهایی تا رفع اختلاف مسدود است."}</p>
            {selected.report.reconciliation.filter(row => !row.balanced).map(row => <p className="mt-1 text-xs text-red-700 group-data-[theme=dark]/theme:text-red-300" key={row.kitLineId}>مغایرت {selected.availableLines.find(x => x.kitLineId === row.kitLineId)?.itemName ?? row.kitLineId}: مانده مورد انتظار {row.expectedRemaining} / شمارش‌شده {row.observedRemaining} / اختلاف {row.difference}</p>)}
            <p className="mt-2 text-xs">توضیحات: {selected.report.notes || "ندارد"}</p>{selected.report.reviewNotes && <p className="mt-1 text-xs">نظر مسئول شیفت: {selected.report.reviewNotes}</p>}
            {canReview && <div className="mt-3 space-y-2 min-w-0"><textarea className={input} rows={2} placeholder="نظر کنترل و علت رد (برای رد الزامی است)" value={reviewNote} onChange={e => setReviewNote(e.target.value)}/><div className="flex flex-wrap gap-2 min-w-0"><button disabled={busy || loading || selected.status !== "VERIFIED" || !selected.report.balanced} className={primary} onClick={() => void perform(`/api/production/consumption/reports/${selected.report!.id}/decision`, { decision: "VERIFIED", notes: reviewNote })}><ShieldCheck className="ml-1 inline" size={16}/> تأیید مانده و مصرف</button><button disabled={busy || loading || !reviewNote.trim()} className="rounded-xl border px-4 py-2 text-sm min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" onClick={() => void perform(`/api/production/consumption/reports/${selected.report!.id}/decision`, { decision: "REJECTED", notes: reviewNote })}>رد و درخواست گزارش اصلاحی</button></div></div>}
          </div>}
          {!canSubmit && !selected.report && <p className="mt-4 text-xs text-[var(--prd-muted)]">گزارش توسط اپراتور صاحب QR پس از ثبت خروجی ایستگاه قابل ثبت است.</p>}
        </>}
      </section>
    </div>
    <details className={panel}>
      <summary className="cursor-pointer font-bold leading-7"><ClipboardCheck size={18} className="ml-1 inline"/> شاخص عملیاتی خروجی تأییدشده</summary>
      <p className="mt-2 text-xs leading-6 text-[var(--prd-muted)]">فقط خروجی ایستگاه‌هایی که هم گزارش خروجی و هم گزارش مصرف آن‌ها تأیید شده باشد شمرده می‌شود. زمان توقف فنی فقط پس از تأیید مستقل کسر می‌شود. این نرخ، امتیاز فردی، معیار جریمه یا مبنای پاداش نیست.</p>
      <div className="mt-4 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="w-full min-w-[620px] text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-right text-xs text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="py-2">اپراتور / دستگاه</th><th>ایستگاه تأییدشده</th><th>زمان قابل ارزیابی</th><th>توقف فنی</th><th>خروجی / ساعت</th></tr></thead><tbody>{overview?.throughput.map(t => <tr className="border-b border-[var(--prd-border)]" key={t.assignmentId}><td className="py-3"><strong>{t.operatorName}</strong><p className="text-xs text-[var(--prd-muted)]">{t.machineName}</p></td><td>{t.verifiedStageCount}</td><td>{t.eligibleMinutes} دقیقه</td><td>{t.excludedTechnicalMinutes} دقیقه</td><td>{t.piecesPerEligibleHour === null ? <span className="text-xs text-[var(--prd-muted)]">{t.reason}</span> : `${t.piecesPerEligibleHour} ${t.unit} / ساعت`}</td></tr>)}</tbody></table></div>
      <p className="mt-3 text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">از این شاخص برای رتبه‌بندی کارکنان استفاده نکن؛ استاندارد زمانی عملیات، کیفیت مواد و سهم واقعی زمان هر کار هنوز در مدل ارزیابی نهایی نشده‌اند.</p>
    </details>
  </main>;
}
