"use client";

import { useState, type FormEvent } from "react";
import { JalaliDatePicker } from "@/components/jalali-date-picker";
import { referralKinds, orderReferralTree, type ParallelTarget, type ReferralKind, type ReferralPriority } from "@/modules/correspondence/parallel-policy";
const kindLabels: Record<ReferralKind, string> = { ACTION: "جهت اقدام", INFORMATION: "جهت اطلاع", REVIEW: "جهت بررسی", APPROVAL: "جهت تأیید", FOLLOW_UP: "جهت پیگیری" };

export type ReferralView = { id: string; workflowRound?: number; parentReferralId?: string | null; targetAssignmentId: string; targetUserId: string; targetName: string; targetUnit: string; note: string; dueAt: string | null; status: "PENDING" | "REPLIED" | "INFORMATIONAL" | "REJECTED" | "CANCELLED"; kind: ReferralKind; priority: ReferralPriority; deadlineState: "OVERDUE" | "DUE_SOON" | "NONE"; interimResponse: string | null; interimRepliedAt: string | null; response: string | null; repliedAt: string | null };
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

function NestedReferralControls({ referralId, busy, loadTargets, onDelegate }: { referralId: string; busy: boolean; loadTargets: (id: string) => Promise<Target[]>; onDelegate: (id: string, targets: ParallelTarget[]) => Promise<boolean> }) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  async function open() {
    if (busy || loading) return;
    setLoading(true); setError("");
    try { setTargets(await loadTargets(referralId)); }
    catch (e) { setError(e instanceof Error ? e.message : "دریافت گیرندگان ناموفق بود."); }
    finally { setLoading(false); }
  }
  return <div className="space-y-2 border-t border-[var(--border)] pt-3">
    {targets === null ? <button type="button" className={btn} disabled={busy || loading} onClick={() => void open()}>{loading ? "در حال بررسی مجوزها…" : "پاراف زیرمجموعه"}</button> : targets.length ? <ParallelReferralForm targets={targets} busy={busy} onCancel={() => setTargets(null)} onSubmit={rows => { void onDelegate(referralId, rows).then(ok => { if (ok) setTargets(null); }); }}/> : <div className="flex flex-wrap items-center gap-2"><p className="text-xs opacity-75">مقصد مجاز برای این پاراف پیدا نشد.</p><button type="button" className={btn} disabled={busy} onClick={() => setTargets(null)}>بستن</button></div>}
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
  </div>;
}

export function ParallelReferralList({ referrals, activeWorkflowRound = 0, activeAssignmentIds = [], busy = false, onReply, onWorkflowDecision, loadNestedTargets, onDelegate, version }: { referrals: ReferralView[]; activeWorkflowRound?: number; activeAssignmentIds?: string[]; busy?: boolean; onReply?: (referralId: string, note: string, kind: "REPLY" | "INTERIM_REPLY") => Promise<boolean>; onWorkflowDecision?: (referralId: string, note: string, kind: "WORKFLOW_APPROVE" | "WORKFLOW_REJECT") => Promise<boolean>; loadNestedTargets?: (id: string) => Promise<Target[]>; onDelegate?: (id: string, targets: ParallelTarget[]) => Promise<boolean>; version?: number }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  if (!referrals.length) return null;
  const current = referrals.filter(r=>(r.workflowRound??0)===activeWorkflowRound);
  const pendingChildren = new Set(current.filter(r => r.status === "PENDING" && r.parentReferralId).map(r => r.parentReferralId));
  const tree = orderReferralTree(referrals);
  const archived = referrals.length-current.length;
  const pending = current.filter(r => r.status === "PENDING").length;
  const done = current.filter(r => r.status === "REPLIED").length;
  const rejected = current.filter(r=>r.status==="REJECTED").length;
  const cancelled = current.filter(r=>r.status==="CANCELLED").length;
  const required = pending + done + rejected + cancelled;
  const overdue = current.filter(r => r.deadlineState === "OVERDUE").length;
  return <section aria-label="پاراف‌های مستقل" className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">پاراف‌های مستقل</h3><span className="text-sm opacity-75">{pending.toLocaleString("fa-IR")} در انتظار پاسخ · {overdue.toLocaleString("fa-IR")} معوق</span></div>{archived>0 && <p className="rounded-lg bg-amber-500/10 p-2 text-xs">{archived.toLocaleString("fa-IR")} پاراف متعلق به دورهای دیگر است؛ در پیشرفت دور فعلی محاسبه نمی‌شود.</p>}{required > 0 && <div className="space-y-1"><p className="text-xs opacity-75">{done.toLocaleString("fa-IR")} از {required.toLocaleString("fa-IR")} پاسخ نهایی ثبت‌شده (بدون رد){rejected>0?` · ${rejected.toLocaleString("fa-IR")} رد شده`:""}{cancelled>0?` · ${cancelled.toLocaleString("fa-IR")} لغو شده`:""}</p><progress className="h-2 w-full accent-emerald-500" max={required} value={done} aria-label="پیشرفت پاسخ‌های الزامی"/></div>}
    {tree.map(({ row: r, depth }) => <article key={r.id} style={{ marginInlineStart: `${Math.min(depth, 4) * 12}px` }} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">{(archived>0||activeWorkflowRound>0)&&<p className="text-xs font-medium opacity-75">دور بازبینی {((r.workflowRound??0)+1).toLocaleString("fa-IR")} · {(r.workflowRound??0)===activeWorkflowRound?"فعلی":"سابقه؛ فاقد اعتبار برای متن فعلی"}</p>}{depth > 0 && <p className="text-xs font-semibold text-[var(--accent)]">↳ پاراف زیرمجموعه · سطح {(depth + 1).toLocaleString("fa-IR")}</p>}<div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{r.targetName} · {r.targetUnit}</p><span className={r.status === "REPLIED" ? "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" : r.status === "REJECTED" ? "text-rose-600" : r.status === "CANCELLED" || r.status === "INFORMATIONAL" ? "opacity-75" : "text-amber-700 group-data-[theme=dark]/theme:text-amber-300"}>{r.status === "REPLIED" ? "پاسخ داده شده" : r.status === "INFORMATIONAL" ? "صرفاً جهت اطلاع" : r.status === "REJECTED" ? "رد شده" : r.status === "CANCELLED" ? "لغو شده پس از رد گردش" : "در انتظار پاسخ"}</span></div><p className="text-xs opacity-75">{kindLabels[r.kind]} · {r.priority === "URGENT" ? "فوری" : "عادی"}</p>{r.deadlineState === "OVERDUE" && <p className="text-sm font-semibold text-rose-700 group-data-[theme=dark]/theme:text-rose-300">مهلت گذشته است</p>}{r.deadlineState === "DUE_SOON" && <p className="text-sm font-semibold text-amber-700 group-data-[theme=dark]/theme:text-amber-300">کمتر از ۲۴ ساعت تا پایان مهلت</p>}<p className="text-xs opacity-75">مهلت: {r.dueAt ? format(r.dueAt) : "بدون مهلت"}</p><p className="whitespace-pre-wrap break-words">{r.note}</p>
      {r.interimResponse && <div className="rounded-lg border border-sky-500/25 p-3"><p className="text-xs opacity-75">آخرین پاسخ موقت{r.interimRepliedAt ? ` — ${format(r.interimRepliedAt)}` : ""}</p><p className="mt-2 whitespace-pre-wrap break-words">{r.interimResponse}</p></div>}
      {(r.status === "REPLIED" || r.status === "REJECTED") && <div className={`rounded-lg border p-3 ${r.status==="REJECTED"?"border-rose-500/25":"border-emerald-500/25"}`}><p className="text-xs opacity-75">{r.status==="REJECTED"?"دلیل رد":"پاسخ ثبت‌شده"}{r.repliedAt ? ` — ${format(r.repliedAt)}` : ""}</p><p className="mt-2 whitespace-pre-wrap break-words">{r.response}</p></div>}
      {(r.workflowRound??0)===activeWorkflowRound && r.status==="PENDING" && onWorkflowDecision && activeAssignmentIds.includes(r.targetAssignmentId) && <div className="space-y-2"><label className="block text-sm">نتیجه الزامی گروه موازی<textarea required maxLength={5000} rows={3} value={drafts[r.id]??""} onChange={e=>setDrafts(old=>({...old,[r.id]:e.target.value}))} className={field} disabled={busy}/></label><div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={busy||!drafts[r.id]?.trim()} onClick={async()=>{const note=drafts[r.id]?.trim();if(note&&!busy&&await onWorkflowDecision(r.id,note,"WORKFLOW_APPROVE"))setDrafts(old=>({...old,[r.id]:""}));}}>{r.kind==="APPROVAL"?"تأیید مرحله":"تکمیل بررسی"}</button><button type="button" className={`${btn} text-rose-600`} disabled={busy||!drafts[r.id]?.trim()} onClick={async()=>{const note=drafts[r.id]?.trim();if(note&&!busy&&await onWorkflowDecision(r.id,note,"WORKFLOW_REJECT"))setDrafts(old=>({...old,[r.id]:""}));}}>رد گردش</button></div><p className="text-xs opacity-75">رد گردش باعث لغو سایر پاسخ‌های در انتظار این گروه می‌شود.</p></div>}
      {(r.workflowRound??0)===activeWorkflowRound && r.status === "PENDING" && onReply && activeAssignmentIds.includes(r.targetAssignmentId) && <form className="space-y-2" onSubmit={async e => { e.preventDefault(); const note = drafts[r.id]?.trim(); if (!note || busy || pendingChildren.has(r.id)) return; if (await onReply(r.id, note, "REPLY")) setDrafts(old => ({ ...old, [r.id]: "" })); }}><label className="block text-sm">پاسخ به پاراف<textarea required maxLength={5000} rows={3} value={drafts[r.id] ?? ""} onChange={e => setDrafts(old => ({ ...old, [r.id]: e.target.value }))} className={field} disabled={busy}/></label><button type="submit" disabled={busy || pendingChildren.has(r.id) || !drafts[r.id]?.trim()} className={primary}>ثبت پاسخ نهایی</button><button type="button" disabled={busy || !drafts[r.id]?.trim()} className={`${btn} mr-2`} onClick={async () => { const note = drafts[r.id]?.trim(); if (!note || busy) return; if (await onReply(r.id, note, "INTERIM_REPLY")) setDrafts(old => ({ ...old, [r.id]: "" })); }}>ثبت پاسخ موقت</button></form>}
      {r.status === "PENDING" && pendingChildren.has(r.id) && <p className="rounded-lg border border-amber-500/30 p-2 text-xs">پاسخ نهایی پس از دریافت پاسخ تمام پاراف‌های الزامی زیرمجموعه فعال می‌شود.</p>}
      {(r.workflowRound??0)===activeWorkflowRound && r.status === "PENDING" && !pendingChildren.has(r.id) && activeAssignmentIds.includes(r.targetAssignmentId) && loadNestedTargets && onDelegate && <NestedReferralControls key={`${r.id}:${version}`} referralId={r.id} busy={busy} loadTargets={loadNestedTargets} onDelegate={onDelegate}/>}
    </article>)}
  </section>;
}
