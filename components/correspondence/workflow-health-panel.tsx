"use client";
import { useState } from "react";
import { AlertTriangle, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import type { WorkflowHealth } from "@/modules/correspondence/service";
const phases = { NOT_WORKFLOW: "نامه بدون الگو", TERMINAL: "گردش پایان‌یافته", INVALID: "ناسازگاری داده", REVISION: "در انتظار اصلاح فرستنده", STAGE: "مرحله الزامی", RETURN: "بازگشت پاسخ", CLOSE: "در انتظار اختتام" };
const scopes = { DATA: "داده گردش", CURRENT: "اقدام فعلی", NEXT: "فعال‌سازی بعدی", RETURN: "مقصد بازگشت", DEADLINE: "مهلت" };
const dates = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
export function WorkflowHealthPanel({ letterId, letterVersion }: { letterId: string; letterVersion: number }) {
  const [data, setData] = useState<WorkflowHealth | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function inspect() {
    setLoading(true); setData(null); setError("");
    try {
      const response = await fetch(`/api/correspondence/oversight/workflow-health?id=${encodeURIComponent(letterId)}`, { cache: "no-store" });
      const json = await response.json();
      if (!response.ok) throw Error(json.error || "بررسی گردش ناموفق بود.");
      const result = json.data as WorkflowHealth;
      if (result.letterId !== letterId || result.letterVersion !== letterVersion) throw Error("نسخه نامه تغییر کرده است؛ صفحه نظارتی را به‌روز کنید.");
      setData(result);
    } catch (e) { setError(e instanceof Error ? e.message : "بررسی گردش ناموفق بود."); }
    finally { setLoading(false); }
  }
  return <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3" aria-label="تشخیص موانع گردش">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 font-bold"><ShieldCheck size={18}/> تشخیص موانع گردش</h3><button type="button" disabled={loading} onClick={inspect} className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50"><RefreshCw size={15} className={loading ? "animate-spin" : ""}/>{loading ? "در حال بررسی" : "بررسی وضعیت فعلی"}</button></div>
    <p className="text-xs text-[var(--muted)]">فقط بررسی خواندنی مرحله و انتقال بعدی؛ هیچ تأیید، جایگزینی مسئول یا تغییری در نامه ثبت نمی‌شود.</p>
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    {data && <div className="space-y-2" aria-live="polite">
      <p className="text-xs text-[var(--muted)]">زمان بررسی: {dates.format(new Date(data.checkedAt))}</p>
      <p className="font-semibold">{phases[data.phase]}{data.stage && ` · ${data.stage.title} (${data.stage.index.toLocaleString("fa-IR")} از ${data.stage.total.toLocaleString("fa-IR")})`}</p>
      {data.stage && <p className="text-sm">{data.stage.parallel ? "موازی" : "ترتیبی"} · {data.stage.pending.toLocaleString("fa-IR")} اقدام ثبت‌نشده</p>}
      {data.deadline.state !== "NONE" && <p className={`flex items-center gap-2 text-sm ${data.deadline.state === "OVERDUE" ? "text-rose-600" : "text-[var(--muted)]"}`}><Clock3 size={16}/>{data.deadline.state === "INVALID" ? "مهلت ناسازگار" : `${data.deadline.state === "OVERDUE" ? "معوق" : "مهلت"}: ${data.deadline.dueAt ? dates.format(new Date(data.deadline.dueAt)) : "—"}`}</p>}
      {data.issues.map((issue, index) => <div key={index} className="rounded-xl border border-[var(--border)] p-2 text-sm"><p className="flex items-center gap-2 font-medium"><AlertTriangle size={16} className={issue.level === "BLOCKER" ? "text-rose-600" : "text-amber-600"}/>{scopes[issue.scope]} · {issue.level === "BLOCKER" ? "مانع" : "هشدار"}</p><p className="mt-1 break-words">{issue.message}</p>{issue.assignmentId && <p className="break-all text-xs text-[var(--muted)]">شناسه انتصاب: {issue.assignmentId}</p>}</div>)}
      {!data.issues.length && ["STAGE", "RETURN", "CLOSE"].includes(data.phase) && <p className="text-sm text-[var(--muted)]">در کنترل‌های انجام‌شده مانعی مشاهده نشد. این نتیجه مجوز اقدام یا تضمین ادامه گردش نیست.</p>}
    </div>}
  </section>;
}
