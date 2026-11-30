"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { exactDurationLabel, type DeficitPreview } from "@/modules/attendance/deficit-preview-view";
import { makeOvertimeRequest, parseOvertimeView, type OvertimeView, type OvertimeViewScope } from "@/modules/attendance/scheduled-overtime-view";

const endpoint = "/api/attendance/hr/monthly/scheduled-overtime";
const inputStyle = "rounded-xl border border-slate-300 bg-transparent px-3 py-2 text-sm group-data-[theme=dark]/theme:border-white/20";
const buttonStyle = `${inputStyle} font-medium hover:border-sky-500 disabled:opacity-50`;
const formatDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium" });
const formatStamp = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });
const dateLabel = (d: string) => formatDate.format(new Date(`${d}T12:00:00Z`));
const statusLabels: Record<string, string> = { PENDING: "دارای ظرفیت بررسی", ZERO_CAPACITY: "ظرفیت فعلی صفر؛ تعیین تکلیف سابقه", NO_CANDIDATE: "بدون اضافه‌کاری مازاد", OUT_OF_SCOPE: "خارج از دامنه اضافه‌کاری عادی", NOT_ELAPSED: "هنوز پایان نیافته", REVIEW_REQUIRED: "نیازمند بررسی شواهد" };
const decisionLabels: Record<string, string> = { APPROVED: "تأیید کامل", PARTIALLY_APPROVED: "تأیید جزئی", REJECTED: "رد شده" };
const errorText = (e: unknown) => e instanceof Error ? e.message : "عملیات ناموفق بود.";
async function json(url: string, options: RequestInit): Promise<unknown> {
  const response = await fetch(url, options);
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : "عملیات ناموفق بود.");
  return body;
}
function Metric({ label, ms }: { label: string; ms: number }) {
  return <div className="rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10"><p className="text-xs">{label}</p><p dir="ltr" className="mt-2 text-lg font-semibold tabular-nums">{exactDurationLabel(ms)}</p></div>;
}
export function OvertimeDecisionDetails({ view }: { view: OvertimeView }) {
  return <div className="space-y-3">
    <p className="text-sm font-medium">{statusLabels[view.status]} — {view.decisionState === "RECORDED" ? "تصمیم ثبت شده" : view.decisionState === "STALE" ? "تصمیم قبلی نیازمند تطبیق" : "بدون تصمیم ثبت‌شده"}</p>
    {view.evidence && <div className="grid gap-2 sm:grid-cols-3">
      <Metric label="جبران کسری" ms={view.evidence.compensatedMilliseconds}/><Metric label="ظرفیت اضافه‌کاری عادی پس از جبران" ms={view.evidence.candidateMilliseconds}/><Metric label="حضور خارج از دامنه این تصمیم" ms={view.evidence.excludedMilliseconds}/>
    </div>}
    {view.decision && <div className="space-y-2 rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10">
      <p className="font-medium">{view.decisionState === "STALE" ? "تصمیم تاریخی (نامعتبر برای محاسبه فعلی)" : "تصمیم ثبت‌شده"} — {decisionLabels[view.decision.status]}</p>
      <div className="grid gap-2 sm:grid-cols-3"><Metric label="جبران کسری در زمان تصمیم" ms={view.decision.compensatedMilliseconds}/><Metric label="مقدار تأییدشده در تصمیم" ms={view.decision.approvedMinutes*60000}/><Metric label="مقدار ردشده در تصمیم" ms={view.decision.rejectedMilliseconds}/></div>
      <p className="text-sm">زمان ثبت: {formatStamp.format(new Date(view.decision.decidedAt))}</p>
      <p className="text-sm break-words">دلیل: {view.decision.reason}</p>
    </div>}
    {view.decisionState === "STALE" && <p role="status" className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">شواهد تغییر کرده‌اند؛ تصمیم قبلی صرفاً سابقه است. {view.canDecide ? "با ثبت تصمیم جدید، سابقه قبلی حفظ و فقط نسخه جدید بررسی می‌شود." : "با وضعیت فعلی ثبت تصمیم جدید مجاز نیست."}</p>}
    {!view.canDecide && view.decisionState === "UNDECIDED" && <p role="status" className="text-sm">با وضعیت فعلی شواهد، دوره یا مهلت اصلاح، ثبت تصمیم مجاز نیست.</p>}
  </div>;
}
export function ScheduledOvertimePanel({ periodId, employeeUserId, preview, onDecisionSaved }: { periodId: string; employeeUserId: string; preview: DeficitPreview; onDecisionSaved?: () => void }) {
  const [day, setDay] = useState("");
  const [view, setView] = useState<OvertimeView | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [minutes, setMinutes] = useState("");
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<"APPROVE" | "REJECT">("APPROVE");
  const request = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); }; }, []);
  const dates = preview.rows;
  const candidates = dates.filter(r => (r.detail?.compensation.remainingCandidateOvertime ?? 0) > 0);
  async function load(workDate: string) {
    if (writing.current) return;
    request.current?.abort();
    setDay(workDate); setView(null); setError(""); setNotice(""); setMinutes(""); setReason(""); setAction("APPROVE");
    if (!dates.some(r => r.workDate === workDate)) { setBusy(false); return; }
    const controller = new AbortController(); request.current = controller; setBusy(true);
    const scope: OvertimeViewScope = { periodId, employeeUserId, workDate };
    try {
      const next = parseOvertimeView(await json(`${endpoint}?${new URLSearchParams(scope)}`, { cache: "no-store", signal: controller.signal }), scope);
      if (!controller.signal.aborted) { setView(next); setMinutes(String(next.evidence?.maxApprovalMinutes ?? 0)); if (!next.evidence?.maxApprovalMinutes) setAction("REJECT"); }
    } catch (e) { if (!controller.signal.aborted) setError(errorText(e)); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writing.current || !view || view.scope.workDate !== day || view.scope.periodId !== periodId || view.scope.employeeUserId !== employeeUserId) return;
    let payload;
    try { payload = makeOvertimeRequest(view, action, minutes, reason); }
    catch (e) { setError(errorText(e)); return; }
    writing.current = true; setSaving(true); setError(""); setNotice("");
    try {
      const result = await json(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" });
      if (!result || typeof result !== "object" || !("payrollIntegrated" in result) || result.payrollIntegrated !== false || !("revision" in result) || result.revision !== payload.revision + 1) throw new Error("پاسخ ثبت تصمیم قابل تأیید نیست.");
      if (mounted.current) { setView(null); setNotice("تصمیم ثبت شد. برای مشاهده سابقه، روز را دوباره دریافت کنید."); onDecisionSaved?.(); }
    } catch (e) {
      if (mounted.current) { setView(null); setError(`${errorText(e)} نتیجه را با دریافت مجدد روز بررسی کنید؛ تصمیم را خودکار تکرار نکنید.`); }
    } finally { writing.current = false; if (mounted.current) setSaving(false); }
  }
  return <section aria-label="مدیریت اضافه‌کاری عادی" className="space-y-4 rounded-2xl border border-slate-200 p-4 group-data-[theme=dark]/theme:border-white/10">
    <header><h3 className="font-semibold">مدیریت اضافه‌کاری عادی</h3><p className="mt-1 text-sm">پس از جبران کسری همان روز؛ تصمیم مستقل از تأیید تردد. فعلاً در حقوق و دستمزد اعمال نمی‌شود.</p></header>
    <p className="text-sm">روزهای دارای ظرفیت در پیش‌نمایش محاسباتی: {candidates.length.toLocaleString("fa-IR")} (شامل روزهای احتمالاً بررسی‌شده؛ تعداد در انتظار تصمیم نیست).</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-48 flex-1 gap-1 text-sm">تاریخ کاری<select className={inputStyle} value={day} disabled={saving} onChange={e => void load(e.target.value)}><option value="">انتخاب روز</option>{dates.map(r => <option key={r.workDate} value={r.workDate}>{dateLabel(r.workDate)}{(r.detail?.compensation.remainingCandidateOvertime ?? 0) > 0 ? " — دارای ظرفیت در پیش‌نمایش" : ""}</option>)}</select></label>
      <button type="button" className={buttonStyle} disabled={!day || busy || saving} onClick={() => void load(day)}>دریافت مجدد روز</button>
    </div>
    {busy && <p role="status">در حال دریافت وضعیت معتبر روز...</p>}
    {saving && <p role="status">در حال ثبت تصمیم...</p>}
    {error && <p role="alert" className="text-sm text-red-600 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {view && <OvertimeDecisionDetails view={view}/>}
    {view?.canDecide && view.evidence && <form className="space-y-3 rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10" onSubmit={submit}>
      <label className="grid gap-1 text-sm">نوع تصمیم<select className={inputStyle} value={action} disabled={saving} onChange={e => setAction(e.target.value === "REJECT" ? "REJECT" : "APPROVE")}><option value="APPROVE" disabled={view.evidence.maxApprovalMinutes === 0}>تأیید کامل یا جزئی</option><option value="REJECT">{view.status === "ZERO_CAPACITY" ? "ثبت رد جایگزین با ظرفیت صفر" : "رد اضافه‌کاری"}</option></select></label>
      {action === "APPROVE" && <label className="grid gap-1 text-sm">دقایق مورد تأیید (حداکثر {view.evidence.maxApprovalMinutes.toLocaleString("fa-IR")})<input className={inputStyle} type="number" min={1} max={view.evidence.maxApprovalMinutes} step={1} required value={minutes} disabled={saving} onChange={e => setMinutes(e.target.value)}/></label>}
      <label className="grid gap-1 text-sm">دلیل تصمیم<textarea className={inputStyle} rows={3} required minLength={5} maxLength={2000} value={reason} disabled={saving} onChange={e => setReason(e.target.value)}/></label>
      <p className="text-xs">در تأیید جزئی، باقیمانده ظرفیت رد می‌شود. تصمیم نهایی این روز فعلاً امکان لغو یا ویرایش مستقیم ندارد.</p>
      <button type="submit" className={buttonStyle} disabled={saving || reason.trim().length < 5 || (action === "APPROVE" && (!/^\d+$/.test(minutes) || Number(minutes) < 1 || Number(minutes) > view.evidence.maxApprovalMinutes))}>ثبت نهایی {action === "REJECT" ? "رد" : "تأیید"} اضافه‌کاری</button>
    </form>}
  </section>;
}
