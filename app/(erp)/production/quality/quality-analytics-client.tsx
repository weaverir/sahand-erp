"use client";
import { CountDistribution, productionTheme, EvidenceCard } from "@/components/production/production-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, RefreshCcw, ShieldCheck, TriangleAlert } from "lucide-react";

type Cause = "MACHINE_FAILURE" | "RAW_MATERIAL_DEFECT" | "PROCESS_ERROR" | "SETUP_LOSS" | "POWER_OUTAGE" | "OPERATOR_ERROR" | "UNDETERMINED";
type Source = {
  handoffId: string; sourceType: "OUTPUT" | "MATERIAL"; sourceId: string; label: string;
  quantity: string; unit: string; orderNumber: string; kitSequence: number;
  operationName: string; operatorName: string; operatorId: string; supervisorId: string;
};
type Case = { id: string; handoffId: string; sourceId: string; sourceType: "OUTPUT" | "MATERIAL"; operatorId: string;
  revision: number; quantity: string; unit: string; cause: Cause; status: "REPORTED" | "CONFIRMED" | "REJECTED";
  note: string; reviewNote: string | null; reportedByUserId: string; reviewedByUserId: string | null; createdAt: string };
type Performance = { id: string; operatorName: string; machineCode: string; machineName: string;
  orderNumber: string; workDate: string; verifiedStages: number; scheduledMinutes: number;
  excludedMachineMinutes: number; eligibleMinutes: number; good: string | null;
  rejected: string | null; outputUnit: string | null; goodPerEligibleHour: number | null;
  yieldPercentage: number | null; reason: string | null };
type Overview = { days: number; performance: Performance[]; sources: Source[]; cases: Case[];
  causeSummary: { sourceType: "OUTPUT" | "MATERIAL"; cause: Cause; unit: string; quantity: string; cases: number }[];
  limits: { assignments: boolean; sources: boolean; cases: boolean } };
type Envelope<T> = { success: boolean; data: T; error?: string };
const causes: Record<Cause, string> = {
  MACHINE_FAILURE: "خرابی دستگاه", RAW_MATERIAL_DEFECT: "ایراد مواد اولیه", PROCESS_ERROR: "خطای فرایند",
  SETUP_LOSS: "ضایعات تنظیم اولیه", POWER_OUTAGE: "قطعی برق", OPERATOR_ERROR: "خطای انسانی (نیازمند بررسی مستقل)",
  UNDETERMINED: "علت نامشخص / در دست بررسی",
};
const panel = "p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const control = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const button = "rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 min-h-11 max-w-full transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
async function api<T>(url: string, method = "GET", data?: unknown) {
  const response = await fetch(url, { method, credentials: "same-origin", cache: "no-store",
    headers: data !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: data === undefined ? undefined : JSON.stringify(data) });
  const body = await response.json() as Envelope<T>;
  if (!response.ok || !body.success) throw new Error(body.error ?? "ارتباط با سرور ناموفق بود.");
  return body.data;
}
function sourceKey(source: Source) { return `${source.sourceType}:${source.sourceId}`; }
export default function QualityAnalyticsClient({ currentUserId, canReview }: { currentUserId: string; canReview: boolean }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [selectedKey, setSelectedKey] = useState("");
  const [cause, setCause] = useState<Cause>("UNDETERMINED");
  const [note, setNote] = useState("");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [caseFilter,setCaseFilter]=useState<"ALL"|Case["status"]>("ALL");
  const visibleOverview=!loading&&!error&&overview?.days===days?overview:null;
  const load = useCallback(async () => {
    setLoading(true);
    try { setOverview(await api<Overview>(`/api/production/quality/overview?days=${days}`)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "اطلاعات دریافت نشد."); }
    finally { setLoading(false); }
  }, [days]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const activeCases = useMemo(() => new Map(visibleOverview?.cases.filter(c => c.status !== "REJECTED")
    .map(c => [`${c.sourceType}:${c.sourceId}`, c]) ?? []), [visibleOverview]);
  const eligibleSources = useMemo(() => visibleOverview?.sources.filter(s =>
    (s.operatorId === currentUserId || s.supervisorId === currentUserId) && !activeCases.has(sourceKey(s))) ?? [], [visibleOverview, activeCases, currentUserId]);
  const selected = eligibleSources.find(s => sourceKey(s) === selectedKey);
  const visibleCases=visibleOverview?.cases.filter(c=>caseFilter==="ALL"||c.status===caseFilter)??[];
  async function act(url: string, payload: unknown) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try { await api(url, "POST", payload); setNotice("عملیات ثبت شد؛ پیش از ثبت مجدد، وضعیت تازه را بررسی کنید.");
      setSelectedKey(""); setNote(""); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "وضعیت عملیات نامشخص است؛ پیش از ثبت مجدد فهرست را بررسی کنید."); }
    finally { setBusy(false); }
  }
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <section className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link href="/production" className="inline-flex items-center gap-1 text-xs text-blue-100"><ArrowRight size={15}/> مرکز تولید</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><ClipboardCheck size={22}/> کیفیت فرایند، علت ضایعات و عملکرد</h1>
        <button onClick={() => void load()} disabled={busy || loading} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30"><RefreshCcw size={14}/> تازه‌سازی</button>
      </div>
      <p className="mt-3 text-sm leading-7 text-blue-100">علت‌ها ابتدا «پیشنهادی» هستند و فقط پس از بازبینی مستقل تأیید می‌شوند. نرخ تولید بر اساس خروجی تأییدشده و زمان قابل‌ارزیابی شیفت است؛ امتیاز عملکرد، مقایسه کارکنان، پاداش یا جریمه نیست.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 min-w-0">
        <label htmlFor="quality-days" className="text-sm min-w-0 max-w-full">بازه گزارش</label>
        <select id="quality-days" value={days} disabled={busy||loading} onChange={e => {setSelectedKey("");setNote("");setReviewNotes({});setDays(Number(e.target.value) as 7 | 30 | 90);}} className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50"><option value={7}>۷ روز</option><option value={30}>۳۰ روز</option><option value={90}>۹۰ روز</option></select>
        <Link href="/production/consumption" className="text-sm text-blue-100">گزارش مصرف مواد</Link>
        <Link href="/production/shifts" className="text-sm text-blue-100">شیفت و خرابی دستگاه</Link>
      </div>
      {error && <p role="alert" className="mt-3 rounded-xl border border-red-300 p-3 text-sm text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-emerald-200">{notice}</p>}
      {visibleOverview && Object.values(visibleOverview.limits).some(Boolean) && <p className="mt-3 flex items-center gap-2 text-xs text-amber-200"><TriangleAlert size={15}/> این نما برای حفظ سرعت به آخرین ۱۲۰ تخصیص، ۲۰۰ ایستگاه و ۲۰۰ پرونده محدود است؛ فهرست کامل و مبنای ارزیابی نهایی نیست.</p>}
    </section>

    {visibleOverview&&<CountDistribution title="وضعیت پرونده‌های علت ضایعات" description="تعداد پرونده‌های خوانده‌شده در بازه گزارش؛ مقدار فیزیکی ضایعات با واحدهای مختلف جمع نشده است." segments={[{label:"در انتظار بازبینی",count:visibleOverview.cases.filter(r=>r.status==="REPORTED").length,tone:"amber"},{label:"تأییدشده",count:visibleOverview.cases.filter(r=>r.status==="CONFIRMED").length,tone:"teal"},{label:"ردشده",count:visibleOverview.cases.filter(r=>r.status==="REJECTED").length,tone:"rose"}]}/>}
    <section className={panel}>
      <h2 className="flex items-center gap-2 text-base font-bold leading-7 [overflow-wrap:anywhere]"><ShieldCheck size={19}/> گزارش توصیفی شیفت‌ها و دستگاه‌ها</h2>
      <p className="mt-2 text-xs leading-6 text-amber-700 group-data-[theme=dark]/theme:text-amber-300">زمان خرابی فنی فقط با تأیید مدیر و فقط برای دلایل غیرمنتسب به اپراتور حذف می‌شود. دقیقه‌های کل شیفت لزوماً زمان کار روی یک عملیات نیست؛ نرخ‌های زیر برای پایش هستند، نه مقایسه فردی.</p>
      <div className="mt-4 grid gap-2 md:hidden">{visibleOverview?.performance.map(row=><EvidenceCard key={row.id} title={row.operatorName} fields={[["تاریخ",row.workDate],["دستور",row.orderNumber],["دستگاه",`${row.machineCode} — ${row.machineName}`],["ایستگاه تأییدشده",row.verifiedStages],["زمان قابل ارزیابی",`${row.eligibleMinutes} دقیقه`],["توقف فنی",`${row.excludedMachineMinutes} دقیقه`],["خروجی و ضایعات",row.good===null?"—":`${row.good} سالم / ${row.rejected} ضایعات (${row.outputUnit})`],["نرخ ساعتی",row.goodPerEligibleHour===null?row.reason:`${row.goodPerEligibleHour} ${row.outputUnit} / ساعت`]]}/>)}</div><div className="mt-4 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="hidden md:table w-full min-w-[960px] text-right text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-xs text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="pb-3">تاریخ / دستور</th><th>اپراتور / دستگاه</th><th>ایستگاه‌های تأییدشده</th><th>زمان قابل ارزیابی</th><th>توقف فنی تأییدشده</th><th>خروجی سالم و ضایعات</th><th>نرخ خروجی در ساعت</th></tr></thead>
        <tbody>{visibleOverview?.performance.map(row => <tr key={row.id} className="border-b align-top border-[var(--prd-border)]"><td className="py-3">{row.workDate}<p className="text-xs text-[var(--prd-muted)]">{row.orderNumber}</p></td><td className="py-3"><strong>{row.operatorName}</strong><p className="text-xs text-[var(--prd-muted)]">{row.machineCode} — {row.machineName}</p></td><td>{row.verifiedStages}</td><td>{row.eligibleMinutes} دقیقه</td><td>{row.excludedMachineMinutes} دقیقه</td><td>{row.good === null ? "—" : `${row.good} سالم / ${row.rejected} ضایعات (${row.outputUnit})`}</td><td>{row.goodPerEligibleHour === null ? <span className="text-xs text-[var(--prd-muted)]">{row.reason}</span> : `${row.goodPerEligibleHour} ${row.outputUnit} / ساعت`}</td></tr>)}</tbody>
      </table></div>
      {!!visibleOverview && !visibleOverview.performance.length && <p className="py-5 text-sm text-[var(--prd-muted)]">اطلاعات تأییدشده‌ای در این بازه وجود ندارد.</p>}
    </section>

    <section className={panel}>
      <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">خلاصه علت‌های تأییدشده در آخرین پرونده‌ها</h2>
      <p className="mt-2 text-xs text-[var(--prd-muted)]">مقادیر فقط از پرونده‌های بازبینی‌شده محاسبه می‌شوند. ضایعات خروجی و ضایعات مواد و همچنین واحدهای متفاوت هرگز با هم جمع نمی‌شوند. این خلاصه به جدیدترین ۲۰۰ پرونده محدود است.</p>
      <div className="mt-3 grid gap-2 md:hidden">{visibleOverview?.causeSummary.map(row=><EvidenceCard key={`${row.sourceType}-${row.cause}-${row.unit}`} title={causes[row.cause]} fields={[["منبع",row.sourceType==="OUTPUT"?"خروجی ایستگاه":"مواد اولیه"],["تعداد پرونده",row.cases],["مجموع ضایعات",`${row.quantity} ${row.unit}`]]}/>)}</div><div className="mt-3 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="hidden md:table w-full min-w-[580px] text-right text-sm border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b text-xs text-[var(--prd-muted)] border-[var(--prd-border)]"><th className="pb-2">منبع</th><th>علت تأییدشده</th><th>تعداد پرونده</th><th>مجموع ضایعات / واحد</th></tr></thead><tbody>
      {visibleOverview?.causeSummary.map(row => <tr key={`${row.sourceType}-${row.cause}-${row.unit}`} className="border-b border-[var(--prd-border)]"><td className="py-3">{row.sourceType === "OUTPUT" ? "خروجی ایستگاه" : "مواد اولیه"}</td><td>{causes[row.cause]}</td><td>{row.cases}</td><td>{row.quantity} {row.unit}</td></tr>)}
      </tbody></table></div>
      {!!visibleOverview && !visibleOverview.causeSummary.length && <p className="py-3 text-sm text-[var(--prd-muted)]">هنوز علت تأییدشده‌ای ثبت نشده است.</p>}
    </section>

    <section className={panel}>
      <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">ثبت علت پیشنهادی ضایعات تأییدشده</h2>
      <p className="mt-2 text-xs text-[var(--prd-muted)]">مقدار و واحد از گزارش تأییدشده خوانده می‌شوند و قابل تغییر نیستند. فعلاً برای هر منبع ضایعات یک علت غالب ثبت می‌شود؛ موارد چندعلتی نیازمند بررسی تفصیلی هستند.</p>
      <div className="mt-4 grid gap-3 md:grid-cols-2 min-w-0">
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>منبع ضایعات</span><select className={control} value={selectedKey} onChange={e => setSelectedKey(e.target.value)}><option value="">انتخاب منبع</option>{eligibleSources.map(s => <option key={sourceKey(s)} value={sourceKey(s)}>{s.orderNumber} / کیت {s.kitSequence} / {s.operationName} / {s.label} ({s.quantity} {s.unit})</option>)}</select></label>
        <label className="space-y-1 text-sm min-w-0 max-w-full"><span>علت پیشنهادی</span><select className={control} value={cause} onChange={e => setCause(e.target.value as Cause)}>{Object.entries(causes).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      </div>
      {selected && <p className="mt-2 text-xs text-[var(--prd-muted)]">اپراتور: {selected.operatorName} | مقدار تأییدشده: {selected.quantity} {selected.unit}</p>}
      <label className="mt-3 block space-y-1 text-sm min-w-0 max-w-full"><span>شرح شواهد / علت</span><textarea className={control} rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="شرح رویداد، دستگاه، وضعیت مواد اولیه و مستندات بررسی"/></label>
      <button className={`${button} mt-3`} disabled={!selected || !note.trim() || busy} onClick={() => selected && void act("/api/production/quality/scrap-cases", { handoffId: selected.handoffId, sourceId: selected.sourceId, sourceType: selected.sourceType, cause, note })}>ثبت برای بازبینی</button>
    </section>

    <section className={panel}>
      <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">پرونده‌های علت ضایعات و بازبینی مستقل</h2>
      <label className="mt-3 block text-sm">وضعیت پرونده<select className={control} value={caseFilter} onChange={e=>setCaseFilter(e.target.value as typeof caseFilter)}><option value="ALL">همه</option><option value="REPORTED">در انتظار بازبینی</option><option value="CONFIRMED">تأییدشده</option><option value="REJECTED">ردشده</option></select></label><p className="mt-2 text-xs text-[var(--prd-muted)]">{visibleOverview?`${visibleCases.length} از ${visibleOverview.cases.length} پرونده دریافت‌شده`:"فهرست جاری در دسترس نیست"}</p><div className="mt-4 space-y-3 min-w-0">{visibleCases.map(c => {
        const src = visibleOverview?.sources.find(s => s.sourceId === c.sourceId && s.sourceType === c.sourceType);
        const allowed = canReview && c.status === "REPORTED" && c.reportedByUserId !== currentUserId && c.operatorId !== currentUserId;
        return <div key={c.id} className="rounded-xl border border-[var(--prd-border)] p-3 text-sm min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0"><strong>{causes[c.cause]}</strong><span className="text-xs text-[var(--prd-muted)]">{c.status === "REPORTED" ? "در انتظار بازبینی" : c.status === "CONFIRMED" ? "علت تأییدشده" : "ردشده"} — نسخه {c.revision}</span></div>
          <p className="mt-1 text-xs text-[var(--prd-muted)]">{src ? `${src.orderNumber} / ${src.label}` : `${c.sourceType} / ${c.sourceId}`} — {c.quantity} {c.unit}</p>
          <p className="mt-2 whitespace-pre-wrap">{c.note}</p>
          {c.reviewNote && <p className="mt-2 text-xs text-[var(--prd-muted)]">نظر بازبین: {c.reviewNote}</p>}
          {allowed && <div className="mt-3 space-y-2 min-w-0"><label className="block text-xs min-w-0 max-w-full">توضیح بازبینی<input className={`${control} mt-1`} value={reviewNotes[c.id] ?? ""} maxLength={1000} onChange={e => setReviewNotes(p => ({ ...p, [c.id]: e.target.value }))} /></label><div className="flex gap-2 min-w-0 flex-wrap"><button disabled={busy || !(reviewNotes[c.id] ?? "").trim()} className={button} onClick={() => void act(`/api/production/quality/scrap-cases/${c.id}/decision`, { decision: "CONFIRMED", note: reviewNotes[c.id] })}>تأیید علت</button><button disabled={busy || !(reviewNotes[c.id] ?? "").trim()} className="rounded-xl border px-4 py-2 text-sm disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" onClick={() => void act(`/api/production/quality/scrap-cases/${c.id}/decision`, { decision: "REJECTED", note: reviewNotes[c.id] })}>رد علت</button></div></div>}
        </div>;
      })}</div>
      {!!visibleOverview && !visibleCases.length && <p className="py-4 text-sm text-[var(--prd-muted)]">پرونده‌ای با این فیلتر یافت نشد.</p>}
    </section>
  </main>;
}
