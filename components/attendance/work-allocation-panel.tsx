"use client";
import { useState } from "react";
import { ALLOCATION_LABELS, type AllocationDay, type AllocationChoice } from "@/modules/attendance/work-allocation-policy";

type Evidence = { id: string; updatedAt: string; evidenceKey: string; days: AllocationDay[] };
const button = "rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40 [[data-theme=dark]_&]:border-white/20";
const field = "w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 [[data-theme=dark]_&]:border-white/20";
export default function WorkAllocationPanel({ recordId, onSaved }: { recordId: string; onSaved: () => void }) {
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [choices, setChoices] = useState<AllocationChoice[]>([]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/attendance/hr/work-allocation/${encodeURIComponent(recordId)}`;
  async function load() {
    setBusy(true); setError(""); setEvidence(null);
    try {
      const res = await fetch(endpoint, { cache: "no-store", credentials: "same-origin" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "دریافت اطلاعات ناموفق بود.");
      if (body.id !== recordId || !Array.isArray(body.days) || !body.days.length || typeof body.evidenceKey !== "string") throw new Error("پاسخ نامعتبر است.");
      const next = body as Evidence;
      setEvidence(next);
      // No default approval: HR must explicitly allocate minutes.
      setChoices(next.days.map(d => ({ date: d.date, regularMinutes: 0, overtimeMinutes: 0 })));
    } catch (e) { setError(e instanceof Error ? e.message : "خطای دریافت اطلاعات"); }
    finally { setBusy(false); }
  }
  const valid = evidence !== null && choices.length === evidence.days.length && choices.every((c,i) => Number.isSafeInteger(c.regularMinutes) && Number.isSafeInteger(c.overtimeMinutes) && c.regularMinutes >= 0 && c.overtimeMinutes >= 0 && c.regularMinutes+c.overtimeMinutes <= evidence.days[i].availableMinutes);
  async function save() {
    if (!evidence || !valid || reason.trim().length < 5 || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ choices, reason, updatedAt: evidence.updatedAt, evidenceKey: evidence.evidenceKey }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "ثبت تصمیم ناموفق بود.");
      setEvidence(null); onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : "خطای ثبت تصمیم"); }
    finally { setBusy(false); }
  }
  return <section className="mt-4 space-y-3 rounded-xl border border-amber-400/50 p-4">
    <h3 className="font-bold">تعیین تکلیف حضور بدون شیفت</h3>
    {!evidence && <button type="button" className={button} disabled={busy} onClick={() => void load()}>بررسی ساعات و نوع روز</button>}
    {error && <p role="alert" className="text-sm text-red-600 [[data-theme=dark]_&]:text-red-300">{error}</p>}
    {evidence && <>
      <p className="text-xs text-slate-500">نوع روز از تقویم سرور دریافت می‌شود. اعداد برحسب دقیقه‌اند. باقیمانده به‌عنوان ساعات تأییدنشده ثبت می‌شود.</p>
      {evidence.days.map((d,i) => <div key={d.date} className="space-y-2 rounded-lg border border-slate-300 p-3 [[data-theme=dark]_&]:border-white/10">
        <p className="font-semibold">{d.date} — {d.availableMinutes.toLocaleString("fa-IR")} دقیقه حضور معتبر</p>
        <div className="grid gap-2 sm:grid-cols-2">{(["regularMinutes", "overtimeMinutes"] as const).map(k => <label key={k} className="space-y-1 text-sm">
          <span>{ALLOCATION_LABELS[d.dayKind][k === "regularMinutes" ? "regular" : "overtime"]}</span>
          <input type="number" min={0} max={d.availableMinutes} step={1} className={field} value={choices[i][k]} disabled={busy} onChange={e => setChoices(old => old.map((c,j) => i === j ? { ...c, [k]: Number(e.target.value) } : c))}/>
        </label>)}</div>
        <p className="text-xs">تأییدنشده: {Math.max(0, d.availableMinutes - choices[i].regularMinutes - choices[i].overtimeMinutes).toLocaleString("fa-IR")} دقیقه</p>
      </div>)}
      <label className="block space-y-1 text-sm"><span>دلیل تصمیم (الزامی)</span><textarea className={field} rows={2} maxLength={2000} value={reason} disabled={busy} onChange={e => setReason(e.target.value)}/></label>
      <div className="flex gap-2"><button type="button" className={button} disabled={busy || !valid || reason.trim().length < 5} onClick={() => void save()}>ثبت نهایی تصمیم</button><button type="button" className={button} disabled={busy} onClick={() => void load()}>تازه‌سازی</button></div>
    </>}
  </section>;
}
