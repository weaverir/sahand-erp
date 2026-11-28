"use client";

import { useState, type FormEvent } from "react";
import { JalaliDatePicker } from "@/components/jalali-date-picker";
import { referralKinds, type ReferralKind, type ReferralPriority } from "@/modules/correspondence/parallel-policy";
const kindLabels: Record<ReferralKind, string> = { ACTION: "جهت اقدام", INFORMATION: "جهت اطلاع", REVIEW: "جهت بررسی", APPROVAL: "جهت تأیید", FOLLOW_UP: "جهت پیگیری" };

export type ReferralView = { id: string; targetAssignmentId: string; targetUserId: string; targetName: string; targetUnit: string; note: string; dueAt: string | null; status: "PENDING" | "REPLIED" | "INFORMATIONAL"; kind: ReferralKind; priority: ReferralPriority; deadlineState: "OVERDUE" | "DUE_SOON" | "NONE"; interimResponse: string | null; interimRepliedAt: string | null; response: string | null; repliedAt: string | null };
type Target = { id: string; responsibilityTitle: string | null; organizationUnit: { name: string }; user: { fullName: string } };
type Draft = { assignmentId: string; note: string; date: string; referralKind: ReferralKind; priority: ReferralPriority };
const field = "w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm !text-[var(--text)] outline-none focus:border-[var(--accent)] disabled:opacity-50";
const btn = "rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold disabled:opacity-40";
const primary = `${btn} !bg-blue-600 !text-white`;
const format = (s: string) => new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" }).format(new Date(s));
const empty = (): Draft => ({ assignmentId: "", note: "", date: "", referralKind: "ACTION", priority: "NORMAL" });

export function ParallelReferralForm({ targets, busy, onSubmit, onCancel }: { targets: Target[]; busy: boolean; onSubmit: (targets: { assignmentId: string; note: string; dueAt: string | null; referralKind: ReferralKind; priority: ReferralPriority }[]) => void; onCancel: () => void }) {
  const [rows, setRows] = useState<Draft[]>([empty()]);
  const [error, setError] = useState("");
  function change(index: number, patch: Partial<Draft>) { setRows(old => old.map((row, i) => i === index ? { ...row, ...patch } : row)); }
  function submit(e: FormEvent) {
    e.preventDefault(); setError("");
    const seen = new Set(rows.map(r => r.assignmentId));
    if (seen.size !== rows.length || rows.some(r => !r.assignmentId || !r.note.trim())) { setError("گیرندگان باید متفاوت باشند و متن هر پاراف الزامی است."); return; }
    try { onSubmit(rows.map(r => ({ assignmentId: r.assignmentId, note: r.note, referralKind: r.referralKind, priority: r.priority, dueAt: r.referralKind !== "INFORMATION" && r.date ? new Date(`${r.date}T23:59:59.999+03:30`).toISOString() : null }))); }
    catch { setError("تاریخ مهلت معتبر نیست."); }
  }
  return <form className="space-y-3" onSubmit={submit}>
    <p className="text-sm opacity-80">هر پاراف اقدام‌دار پاسخ مستقل دارد؛ پاراف جهت اطلاع مانع خاتمه نامه نیست.</p>
    {rows.map((r, i) => <fieldset key={i} disabled={busy} className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"><legend className="px-2 text-sm font-semibold">گیرنده {(i + 1).toLocaleString("fa-IR")}</legend>
      <label className="block text-sm">مسئولیت سازمانی<select className={field} required value={r.assignmentId} onChange={e => change(i, { assignmentId: e.target.value })}><option value="">انتخاب گیرنده</option>{targets.map(t => <option key={t.id} value={t.id} disabled={rows.some((row, j) => j !== i && row.assignmentId === t.id)}>{t.organizationUnit.name} — {t.user.fullName} — {t.responsibilityTitle ?? "مسئولیت سازمانی"}</option>)}</select></label>
      <div className="grid gap-2 sm:grid-cols-2"><label className="block text-sm">نوع پاراف<select className={field} value={r.referralKind} onChange={e => { const referralKind = e.target.value as ReferralKind; change(i, { referralKind, ...(referralKind === "INFORMATION" ? { date: "" } : {}) }); }}>{referralKinds.map(k => <option key={k} value={k}>{kindLabels[k]}</option>)}</select></label><label className="block text-sm">اولویت<select className={field} value={r.priority} onChange={e => change(i, { priority: e.target.value as ReferralPriority })}><option value="NORMAL">عادی</option><option value="URGENT">فوری</option></select></label></div>
      <label className="block text-sm">متن پاراف<textarea className={field} required maxLength={5000} rows={3} value={r.note} onChange={e => change(i, { note: e.target.value })}/></label>
      {r.referralKind === "INFORMATION" ? <p className="text-xs opacity-75">نیازمند پاسخ نیست؛ ارسال به معنی مطالعه گیرنده نیست.</p> : <div className="space-y-1"><p className="text-sm">مهلت اختیاری (پایان روز به وقت تهران)</p><JalaliDatePicker value={r.date} onChange={date => change(i, { date })} disabled={busy}/>{r.date && <button type="button" className={btn} onClick={() => change(i, { date: "" })}>حذف مهلت</button>}</div>}
      {rows.length > 1 && <button type="button" className={btn} onClick={() => setRows(old => old.filter((_, j) => j !== i))}>حذف گیرنده</button>}
    </fieldset>)}
    {error && <p role="alert" className="text-rose-700 group-data-[theme=dark]/theme:text-rose-300">{error}</p>}
    <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || rows.length >= Math.min(10, targets.length)} className={btn} onClick={() => setRows(old => [...old, empty()])}>+ گیرنده دیگر</button><button type="submit" disabled={busy || !targets.length} className={primary}>ثبت پاراف‌ها</button><button type="button" disabled={busy} onClick={onCancel} className={btn}>انصراف</button></div>
  </form>;
}

export function ParallelReferralList({ referrals, activeAssignmentIds = [], busy = false, onReply }: { referrals: ReferralView[]; activeAssignmentIds?: string[]; busy?: boolean; onReply?: (referralId: string, note: string, kind: "REPLY" | "INTERIM_REPLY") => Promise<boolean> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!referrals.length) return null;
  const pending = referrals.filter(r => r.status === "PENDING").length;
  const done = referrals.filter(r => r.status === "REPLIED").length;
  const required = pending + done;
  const overdue = referrals.filter(r => r.deadlineState === "OVERDUE").length;
  return <section aria-label="پاراف‌های مستقل" className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">پاراف‌های مستقل</h3><span className="text-sm opacity-75">{pending.toLocaleString("fa-IR")} در انتظار پاسخ · {overdue.toLocaleString("fa-IR")} معوق</span></div>{required > 0 && <div className="space-y-1"><p className="text-xs opacity-75">{done.toLocaleString("fa-IR")} از {required.toLocaleString("fa-IR")} پاسخ نهایی الزامی</p><progress className="h-2 w-full accent-emerald-500" max={required} value={done} aria-label="پیشرفت پاسخ‌های الزامی"/></div>}
    {referrals.map(r => <article key={r.id} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{r.targetName} · {r.targetUnit}</p><span className={r.status === "REPLIED" ? "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" : r.status === "INFORMATIONAL" ? "opacity-75" : "text-amber-700 group-data-[theme=dark]/theme:text-amber-300"}>{r.status === "REPLIED" ? "پاسخ داده شده" : r.status === "INFORMATIONAL" ? "صرفاً جهت اطلاع" : "در انتظار پاسخ"}</span></div><p className="text-xs opacity-75">{kindLabels[r.kind]} · {r.priority === "URGENT" ? "فوری" : "عادی"}</p>{r.deadlineState === "OVERDUE" && <p className="text-sm font-semibold text-rose-700 group-data-[theme=dark]/theme:text-rose-300">مهلت گذشته است</p>}{r.deadlineState === "DUE_SOON" && <p className="text-sm font-semibold text-amber-700 group-data-[theme=dark]/theme:text-amber-300">کمتر از ۲۴ ساعت تا پایان مهلت</p>}<p className="text-xs opacity-75">مهلت: {r.dueAt ? format(r.dueAt) : "بدون مهلت"}</p><p className="whitespace-pre-wrap break-words">{r.note}</p>
      {r.interimResponse && <div className="rounded-lg border border-sky-500/25 p-3"><p className="text-xs opacity-75">آخرین پاسخ موقت{r.interimRepliedAt ? ` — ${format(r.interimRepliedAt)}` : ""}</p><p className="mt-2 whitespace-pre-wrap break-words">{r.interimResponse}</p></div>}
      {r.status === "REPLIED" && <div className="rounded-lg border border-emerald-500/25 p-3"><p className="text-xs opacity-75">پاسخ ثبت‌شده{r.repliedAt ? ` — ${format(r.repliedAt)}` : ""}</p><p className="mt-2 whitespace-pre-wrap break-words">{r.response}</p></div>}
      {r.status === "PENDING" && onReply && activeAssignmentIds.includes(r.targetAssignmentId) && <form className="space-y-2" onSubmit={async e => { e.preventDefault(); const note = drafts[r.id]?.trim(); if (!note || busy) return; if (await onReply(r.id, note, "REPLY")) setDrafts(old => ({ ...old, [r.id]: "" })); }}><label className="block text-sm">پاسخ به پاراف<textarea required maxLength={5000} rows={3} value={drafts[r.id] ?? ""} onChange={e => setDrafts(old => ({ ...old, [r.id]: e.target.value }))} className={field} disabled={busy}/></label><button type="submit" disabled={busy || !drafts[r.id]?.trim()} className={primary}>ثبت پاسخ نهایی</button><button type="button" disabled={busy || !drafts[r.id]?.trim()} className={`${btn} mr-2`} onClick={async () => { const note = drafts[r.id]?.trim(); if (!note || busy) return; if (await onReply(r.id, note, "INTERIM_REPLY")) setDrafts(old => ({ ...old, [r.id]: "" })); }}>ثبت پاسخ موقت</button></form>}
    </article>)}
  </section>;
}
