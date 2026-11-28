"use client";
import OfficeRecordLinks from "@/components/office-links/record-links";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { mailboxView, letterFlags, emptyMailFilters, type MailTab, type MailFilters } from "@/modules/correspondence/workspace-view";
import { ParallelReferralForm, ParallelReferralList, type ReferralView } from "@/components/correspondence/parallel-referrals";
import {
  Archive,
  ArrowUpLeft,
  GitBranch,
  Search,
  CheckCheck,
  Clock3,
  FilePlus2,
  FileText,
  Inbox,
  Mail,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
type Assignment = {
  id: string;
  responsibilityTitle: string | null;
  organizationUnit: { name: string };
  managerAssignmentId: string | null;
};
type Letter = {
  id: string;
  subject: string;
  priority: "NORMAL" | "URGENT";
  status: string;
  senderUserId: string;
  senderAssignmentId: string;
  currentReviewerAssignmentId: string | null;
  createdAt: string;
  version: number;
  referrals: Pick<ReferralView, "id" | "targetAssignmentId" | "targetUserId" | "status" | "deadlineState">[];
};
type LetterDetails = {
  id: string;
  subject: string;
  body: string;
  version: number;
  status: string;
  referrals: ReferralView[];
  actions: Array<{
    id: string;
    action: string;
    note: string | null;
    createdAt: string;
  }>;
};
type ActionDecision = "REFER" | "REPLY_AND_CLOSE" | "PARALLEL" | "APPROVE_AND_FORWARD" | "CLOSE_AT_TOP" | "REJECT";
const decisionLabels: Record<ActionDecision, string> = { REFER: "پاراف و ارجاع", REPLY_AND_CLOSE: "پاسخ نهایی و خاتمه", PARALLEL: "پاراف چندگیرنده‌ای", APPROVE_AND_FORWARD: "تأیید و ارجاع به مافوق", CLOSE_AT_TOP: "خاتمه در رأس", REJECT: "رد نامه" };
const noteRequired = (decision: ActionDecision) => decision === "REFER" || decision === "REPLY_AND_CLOSE";
type ReferralTarget = { id: string; responsibilityTitle: string | null; organizationUnit: { name: string }; user: { fullName: string } };
function actionText(value: string) { return ({ SENT: "ارسال اولیه", FORWARDED: "تأیید و ارجاع به مافوق", REFERRED: "پاراف و ارجاع", PARALLEL_REFERRED: "پاراف مستقل", REFERRAL_REPLIED: "پاسخ به پاراف", REFERRAL_INTERIM_REPLIED: "پاسخ موقت پاراف", REPLIED: "پاسخ نهایی", REJECTED: "رد نامه", CLOSED: "مختومه" } as Record<string, string>)[value] ?? value; }
const cardClass = "min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface-strong)] shadow-sm";
const muted = "text-[var(--muted)]";
const inputClass = "mt-1.5 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5 text-sm !text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] disabled:opacity-50";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-40";
const primaryButton = "inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold !text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40";
const number = (value: number) => value.toLocaleString("fa-IR");
const dateFormatter = new Intl.DateTimeFormat(
  "fa-IR-u-ca-persian",
  {
    dateStyle: "medium",
    timeZone: "Asia/Tehran",
  }
);
const dateTimeFormatter = new Intl.DateTimeFormat(
  "fa-IR-u-ca-persian",
  {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }
);
function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : dateFormatter.format(date);
}
function formatDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : dateTimeFormatter.format(date);
}
function statusText(value: string) {
  const labels: Record<string, string> = {
    PENDING: "در انتظار بررسی",
    APPROVED: "تأییدشده",
    REJECTED: "ردشده",
    CLOSED: "مختومه",
    COMPLETED: "تکمیل‌شده",
    CANCELLED: "لغوشده",
  };
  return labels[value] ?? value;
}
function statusClass(value: string) {
  return value === "PENDING" ? "bg-amber-500/10 text-amber-700 group-data-[theme=dark]/theme:text-amber-300" : value === "REJECTED" ? "bg-rose-500/10 text-rose-700 group-data-[theme=dark]/theme:text-rose-300" : value === "CLOSED" ? "bg-emerald-500/10 text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300" : "bg-[var(--surface)] text-[var(--muted)]";
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[char] ?? char;
  });
}
function printLetter(
  letter: LetterDetails,
  metadata?: Letter,
  popup?: Window | null
) {
  const printWindow =
    popup ?? window.open("", "_blank", "width=900,height=1100");
  if (!printWindow) return false;
  const safeSubject = escapeHtml(letter.subject);
  const safeBody = escapeHtml(letter.body).replace(/\r?\n/g, "<br>");
  const safeId = escapeHtml(letter.id);
  const createdAt = metadata
    ? formatDate(metadata.createdAt)
    : "—";
  const priority =
    metadata?.priority === "URGENT" ? "فوری" : "عادی";
  const logoUrl = escapeHtml(new URL("/logo.png", window.location.origin).href);
  const html = `
<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeSubject}</title>
<style>
@page { size: A4; margin: 18mm; }
* { box-sizing: border-box; }
body {
  margin: 0;
  background: #fff;
  color: #172033;
  font-family: Tahoma, Arial, sans-serif;
  font-size: 12px;
  line-height: 2.1;
}
.letter { width: 100%; }
.header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 20px;
  border-bottom: 2px solid #1d4ed8;
  padding-bottom: 18px;
}
.brand { display: flex; align-items: center; gap: 14px; }
.brand img { width: 120px; height: 90px; object-fit: contain; flex-shrink: 0; }
.company-name { font-size: 17px; font-weight: 800; color: #17376b; line-height: 1.8; }
.subtitle { font-size: 11px; color: #64748b; }
.meta { font-size: 11px; line-height: 2.2; text-align: left; }
.title { margin-top: 28px; font-size: 14px; font-weight: bold; }
.body {
  min-height: 350px;
  margin-top: 28px;
  font-size: 13px;
  line-height: 2.7;
  overflow-wrap: anywhere;
}
.footer {
  margin-top: 55px;
  padding-top: 18px;
  border-top: 1px solid #cbd5e1;
  font-size: 10px;
  color: #64748b;
}
@media screen {
  body { padding: 40px; background: #e2e8f0; }
  .letter {
    max-width: 794px;
    min-height: 1123px;
    margin: auto;
    padding: 55px;
    background: white;
    box-shadow: 0 10px 40px #0002;
  }
}
</style>
</head>
<body>
<article class="letter">
  <header class="header">
    <div>
      <div class="brand">
        <img id="company-logo" src="${logoUrl}" alt="لوگوی شرکت سهند پیشرو ارتباطات کیان">
        <div>
          <div class="company-name">شرکت سهند پیشرو ارتباطات کیان</div>
          <div class="subtitle">مکاتبات اداری و سازمانی</div>
        </div>
      </div>
    </div>
    <div class="meta">
      <div>تاریخ: ${escapeHtml(createdAt)}</div>
      <div>شناسه نامه: ${safeId}</div>
      <div>اولویت: ${priority}</div>
    </div>
  </header>
  <div class="title">موضوع: ${safeSubject}</div>
  <div class="body">${safeBody}</div>
  <footer class="footer">
    این نامه از سامانه مکاتبات سازمانی شرکت سهند پیشرو ارتباطات کیان صادر شده است.
  </footer>
</article>
<script>
window.addEventListener("load", function () {
  var logo = document.getElementById("company-logo");
  var printOnce = function () { setTimeout(function () { window.print(); }, 200); };
  if (logo && !logo.complete) {
    logo.addEventListener("load", printOnce, { once: true });
    logo.addEventListener("error", printOnce, { once: true });
  } else { printOnce(); }
});
</script>
</body>
</html>`;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  return true;
}
export default function CorrespondencePage() {
  const [assignments, setAssignments] =
    useState<Assignment[]>([]);
  const [letters, setLetters] = useState<Letter[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] =
    useState<"NORMAL" | "URGENT">("NORMAL");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<MailTab>("inbox");
  const [filters, setFilters] = useState<MailFilters>(emptyMailFilters);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [detailTab, setDetailTab] = useState<"body" | "history">("body");
  const detailRef = useRef<HTMLElement>(null);
  const composeRef = useRef<HTMLElement>(null);
  const [selected, setSelected] =
    useState<LetterDetails | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [loadingLetter, setLoadingLetter] = useState(false);
  const [printingId, setPrintingId] =
    useState<string | null>(null);
  const reload = useCallback((signal?: AbortSignal) => {
    return Promise.all([
      fetch("/api/correspondence/assignments", { cache: "no-store", signal }),
      fetch("/api/correspondence", { cache: "no-store", signal }),
    ]).then(async ([a, l]) => {
      if (signal?.aborted) return;
      if (!a.ok || !l.ok) {
        throw new Error("دریافت اطلاعات کارتابل ناموفق بود.");
      }
      const aa = await a.json();
      const ll = await l.json();
      if (signal?.aborted) return;
      if (!Array.isArray(aa.data) || !Array.isArray(ll.data)) throw new Error("اطلاعات کارتابل نامعتبر است.");
      setAssignments(aa.data);
      setLetters(ll.data);
      setAssignmentId((old) => aa.data.some((a: Assignment) => a.id === old) ? old : aa.data[0]?.id || "");
      setLoaded(true);
      return true;
    }).catch(() => {
      if (!signal?.aborted) { setLoaded(false); setError("دریافت اطلاعات کارتابل ناموفق بود."); }
      return false;
    });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, [reload]);
  useEffect(() => {
    if (!composeOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        setComposeOpen(false);
      }
    };
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onEscape);
    return () => {
      document.body.style.overflow = oldOverflow;
      window.removeEventListener("keydown", onEscape);
    };
  }, [composeOpen, busy]);
  useEffect(() => {
    if (!composeOpen) return;
    const dialog = composeRef.current;
    const previous = document.activeElement;
    dialog?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')).filter(el => el.getClientRects().length > 0);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first || !last) { event.preventDefault(); dialog.focus(); return; }
      if (!dialog.contains(document.activeElement) || document.activeElement === dialog || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault(); (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => { document.removeEventListener("keydown", trap); if (previous instanceof HTMLElement) previous.focus(); };
  }, [composeOpen]);
  async function openLetter(id: string) {
    setError("");
    setLoadingLetter(true);
    if (selected?.id !== id) { setSelected(null); setDetailTab("body"); }
    setActionForm(null);
    try {
      const response = await fetch(
        `/api/correspondence/${encodeURIComponent(id)}`,
        { cache: "no-store" }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload.error || "نمایش نامه ناموفق بود."
        );
      }
      setSelected(payload.data);
    } catch (err) {
      setSelected(null);
      setError(
        err instanceof Error
          ? err.message
          : "نمایش نامه ناموفق بود."
      );
    } finally {
      setLoadingLetter(false);
    }
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/correspondence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentId,
          subject,
          body,
          priority,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "ثبت نامه ناموفق بود.");
      }
      setSubject("");
      setBody("");
      setPriority("NORMAL");
      setComposeOpen(false);
      setFilter("sent");
      setFilters(emptyMailFilters);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا");
    } finally {
      setBusy(false);
    }
  }
  const [actionForm, setActionForm] = useState<{ letter: Letter; decision: ActionDecision } | null>(null);
  const [targets, setTargets] = useState<ReferralTarget[]>([]);
  const [targetId, setTargetId] = useState("");
  const [actionNote, setActionNote] = useState("");
  async function startAction(letter: Letter, decision: ActionDecision) {
    setError(""); setTargets([]); setTargetId(""); setActionNote("");
    if (decision === "REFER" || decision === "PARALLEL") {
      setBusy(true);
      try {
        const res = await fetch(`/api/correspondence/${encodeURIComponent(letter.id)}/targets`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "دریافت گیرندگان ناموفق بود.");
        setTargets(json.data);
      } catch (e) { setError(e instanceof Error ? e.message : "خطا"); return; }
      finally { setBusy(false); }
    }
    setActionForm({ letter, decision });
  }
  async function parallelAction(letterId: string, command: object) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/correspondence/${encodeURIComponent(letterId)}/referrals`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command) });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) { if (await reload()) await openLetter(letterId); setActionForm(null); }
        throw new Error(data.error || "عملیات پاراف ناموفق بود.");
      }
      setActionForm(null); if (await reload()) await openLetter(letterId); return true;
    } catch (err) { setError(err instanceof Error ? err.message : "خطا"); return false; }
    finally { setBusy(false); }
  }
  async function decide(letter: Letter, decision: ActionDecision, noteInput: string, target?: string) {
    const selectedAssignment = assignments.find(
      (a) => a.id === letter.currentReviewerAssignmentId
    );
    if (!selectedAssignment) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/correspondence/${encodeURIComponent(
          letter.id
        )}/decision`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assignmentId: selectedAssignment.id,
            decision,
            note: noteInput,
            expectedVersion: letter.version,
            targetAssignmentId: target,
          }),
        }
      );
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) { if (await reload()) await openLetter(letter.id); }
        throw new Error(data.error || "اقدام ناموفق بود.");
      }
      setActionForm(null);
      const refreshed = await reload();
      if (refreshed && selected?.id === letter.id) {
        await openLetter(letter.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "خطا");
    } finally {
      setBusy(false);
    }
  }
  async function handlePrint(letterId: string) {
    if (printingId) return;
    setError("");
    setPrintingId(letterId);
    // Open synchronously to avoid popup blockers.*
    const popup = window.open(
      "",
      "_blank",
      "width=900,height=1100"
    );
    if (!popup) {
      setError("مرورگر پنجره چاپ را مسدود کرده است.");
      setPrintingId(null);
      return;
    }
    try {
      const response = await fetch(
        `/api/correspondence/${encodeURIComponent(letterId)}`,
        { cache: "no-store" }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload.error || "دریافت نامه برای چاپ ناموفق بود."
        );
      }
      const details = payload.data as LetterDetails;
      const metadata = letters.find(
        (letter) => letter.id === letterId
      );
      printLetter(details, metadata, popup);
    } catch (err) {
      popup.close();
      setError(
        err instanceof Error ? err.message : "خطا در چاپ نامه"
      );
    } finally {
      setPrintingId(null);
    }
  }
  const { rows, counts, summary } = mailboxView(letters, assignments, filter, filters);
  const ids = new Set(assignments.map(a => a.id));
  const selectedMeta = selected ? letters.find(l => l.id === selected.id) : undefined;
  const selectedFlags = selectedMeta ? letterFlags(selectedMeta, ids) : null;
  const disabled = busy || loadingLetter || refreshing;
  const currentSnapshot = loaded && !!selected && !!selectedMeta && selectedMeta.version === selected.version;
  const tabs = [
    { value: "inbox" as const, label: "دریافتی", icon: Inbox },
    { value: "sent" as const, label: "ارسالی", icon: Send },
    { value: "referrals" as const, label: "ارجاعات من", icon: GitBranch },
    { value: "archive" as const, label: "بایگانی", icon: Archive },
    { value: "all" as const, label: "همه مکاتبات", icon: Mail },
  ];
  const stats = [
    { label: "نامه‌های قابل مشاهده", value: counts.all, Icon: Mail, tone: "text-[var(--accent)]", tab: "all" as const },
    { label: "دریافتی", value: counts.inbox, Icon: Inbox, tone: "text-[var(--accent)]", tab: "inbox" as const },
    { label: "نامه‌های مختومه", value: summary.closed, Icon: CheckCheck, tone: "text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300", tab: "archive" as const },
    { label: "نامه با پاراف معوق من", value: summary.overdue, Icon: Clock3, tone: "text-rose-700 group-data-[theme=dark]/theme:text-rose-300", tab: "all" as const },
  ];
  const distribution = [
    { label: "در انتظار", value: summary.pending, color: "bg-amber-500" },
    { label: "مختومه", value: summary.closed, color: "bg-emerald-500" },
    { label: "ردشده", value: summary.rejected, color: "bg-rose-500" },
    { label: "سایر", value: summary.other, color: "bg-slate-400" },
  ];
  function chooseTab(tab: MailTab) { setFilter(tab); setFilters(emptyMailFilters); }
  function changeFilter<K extends keyof MailFilters>(key: K, value: MailFilters[K]) { setFilters(old => ({ ...old, [key]: value })); }
  async function refreshWorkspace() {
    setRefreshing(true); setError(""); setActionForm(null);
    try { if (await reload() && selected) await openLetter(selected.id); } finally { setRefreshing(false); }
  }
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId && window.matchMedia("(max-width: 1279px)").matches) detailRef.current?.focus();
  }, [selectedId]);
  return (
    <main dir="rtl" className="mx-auto min-h-full w-full max-w-[1700px] space-y-5 p-3 text-[var(--text)] sm:p-5 lg:p-6">
      <header className={`${cardClass} flex flex-wrap items-center justify-between gap-4 p-5`}>
        <div className="flex min-w-0 items-center gap-3"><div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"><Mail size={24}/></div><div><p className={`text-xs ${muted}`}>اتوماسیون اداری / فضای کاری شخصی</p><h1 className="mt-1 text-xl font-black sm:text-2xl">کارتابل مکاتبات</h1><p className={`mt-1 text-sm ${muted}`}>نامه‌ها، پاراف‌ها و پاسخ‌های سازمانی در یک فضا</p></div></div>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={disabled || (!loaded && !error)} className={secondaryButton} onClick={() => void refreshWorkspace()}><RefreshCw size={16} className={refreshing ? "animate-spin motion-reduce:animate-none" : ""}/> به‌روزرسانی</button><button type="button" disabled={disabled || !loaded || !assignments.length} className={primaryButton} onClick={() => { setError(""); setComposeOpen(true); }}><FilePlus2 size={18}/> نامه جدید</button></div>
      </header>
      {error && !composeOpen && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 group-data-[theme=dark]/theme:text-rose-300">{error}</p>}
      {loaded && !assignments.length && <p role="status" className={`${cardClass} p-3 text-sm ${muted}`}>برای ایجاد نامه، حساب شما باید انتصاب سازمانی فعال داشته باشد. از مدیر سیستم بخواهید ساختار انتصاب را بررسی کند.</p>}
      {!loaded && !error && <p role="status" className={muted}>در حال دریافت کارتابل…</p>}
      {loaded && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{stats.map(({label,value,Icon,tone,tab},i) => <button type="button" disabled={disabled} key={label} onClick={() => { chooseTab(tab); if (i === 2) changeFilter("status", "CLOSED"); if (i === 3) changeFilter("deadline", "OVERDUE"); }} className={`${cardClass} flex min-w-0 flex-col items-start gap-2 p-4 text-right hover:border-[var(--accent)]`}><Icon size={20} className={tone}/><span className={`text-xs sm:text-sm ${muted}`}>{label}</span><strong className="text-2xl font-black tabular-nums">{number(value)}</strong></button>)}</div>
        <section aria-label="توزیع وضعیت نامه‌های قابل مشاهده" className={`${cardClass} space-y-3 p-4`}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-bold">وضعیت مکاتبات</h2><span className={`text-xs ${muted}`}>بر اساس حداکثر ۱۰۰ نامه اخیر دریافتی از سرور، نه کل سازمان</span></div>{counts.all > 0 ? <><div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-hover)]" aria-hidden="true">{distribution.filter(x=>x.value>0).map(x=><div key={x.label} className={x.color} style={{width:`${x.value/counts.all*100}%`}}/>)}</div><div className="flex flex-wrap gap-x-5 gap-y-2">{distribution.map(x=><span key={x.label} className={`inline-flex items-center gap-2 text-xs ${muted}`}><span className={`size-2 rounded-full ${x.color}`} aria-hidden="true"/>{x.label}: <b className="text-[var(--text)]">{number(x.value)}</b></span>)}</div></> : <p className={`text-sm ${muted}`}>هنوز نامه‌ای برای نمایش نمودار وجود ندارد.</p>}</section>
        <div className="grid min-w-0 items-start gap-4 md:grid-cols-[170px_minmax(0,1fr)] xl:grid-cols-[180px_minmax(260px,0.85fr)_minmax(0,1.35fr)]">
          <nav aria-label="دسته‌بندی کارتابل" className={`${cardClass} grid gap-1 p-2 max-md:grid-cols-2`}><p className={`px-3 py-2 text-xs ${muted} max-md:col-span-2`}>پوشه‌های کارتابل</p>{tabs.map(({value,label,icon:Icon})=><button type="button" key={value} aria-pressed={filter===value} disabled={disabled} onClick={()=>chooseTab(value)} className={`flex min-w-0 items-center gap-2 rounded-xl px-3 py-3 text-right text-sm ${filter===value?"bg-[var(--accent-soft)] font-bold text-[var(--accent)]":"hover:bg-[var(--surface-hover)]"}`}><Icon size={17} className="shrink-0"/><span className="flex-1">{label}</span><span className="tabular-nums">{number(counts[value])}</span></button>)}<p className={`px-3 py-2 text-xs leading-6 ${muted} max-md:col-span-2`}>بایگانی، نمای نامه‌های مختومه و ردشده است؛ حذف نامه نیست.</p></nav>
          <section aria-label="فهرست مکاتبات" className={`${cardClass} min-w-0 overflow-hidden`}>
            <div className="space-y-3 border-b border-[var(--border)] p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-bold">{tabs.find(t=>t.value===filter)?.label}</h2><span className={`text-xs ${muted}`}>{number(rows.length)} نامه</span></div><label className="relative block"><span className="sr-only">جستجوی موضوع یا شناسه</span><Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"/><input className={`${inputClass} !mt-0 !pr-9`} type="search" placeholder="جستجوی موضوع یا شناسه" value={filters.query} onChange={e=>changeFilter("query",e.target.value)}/></label>
              <div className="grid grid-cols-2 gap-2 text-xs"><label>اولویت<select className={inputClass} value={filters.priority} onChange={e=>changeFilter("priority",e.target.value)}><option value="">همه</option><option value="NORMAL">عادی</option><option value="URGENT">فوری</option></select></label><label>وضعیت<select className={inputClass} value={filters.status} onChange={e=>changeFilter("status",e.target.value)}><option value="">همه</option><option value="PENDING">در انتظار</option><option value="CLOSED">مختومه</option><option value="REJECTED">ردشده</option></select></label><label>مهلت پاراف من<select className={inputClass} value={filters.deadline} onChange={e=>changeFilter("deadline",e.target.value)}><option value="">همه</option><option value="OVERDUE">معوق</option><option value="DUE_SOON">نزدیک</option></select></label><label>واحد مسئولیت من<select className={inputClass} value={filters.unit} onChange={e=>changeFilter("unit",e.target.value)}><option value="">همه</option>{[...new Set(assignments.map(a=>a.organizationUnit.name))].map(u=><option key={u} value={u}>{u}</option>)}</select></label></div><button type="button" className="text-xs font-medium text-[var(--accent)]" onClick={()=>setFilters(emptyMailFilters)}>پاک کردن فیلترها</button>
            </div>
            <div className="divide-y divide-[var(--border)] xl:max-h-[65vh] xl:overflow-y-auto">{rows.map(letter=>{ const flags=letterFlags(letter,ids); return <button type="button" key={letter.id} aria-pressed={selected?.id===letter.id} disabled={disabled} onClick={()=>void openLetter(letter.id)} className={`block w-full min-w-0 space-y-2 p-4 text-right hover:bg-[var(--surface-hover)] disabled:opacity-60 ${selected?.id===letter.id?"border-r-2 border-[var(--accent)] bg-[var(--accent-soft)]":""}`}><div className="flex items-start gap-2"><FileText size={17} className="mt-0.5 shrink-0 text-[var(--accent)]"/><span className="min-w-0 flex-1 break-words text-sm font-bold [overflow-wrap:anywhere]">{letter.subject}</span><ArrowUpLeft size={15} className={`shrink-0 ${muted}`}/></div><p className={`text-xs ${muted}`}>{formatDate(letter.createdAt)}</p><div className="flex flex-wrap gap-1.5 text-xs"><span className={`rounded-md px-2 py-1 ${statusClass(letter.status)}`}>{statusText(letter.status)}</span>{letter.priority==="URGENT" && <span className="rounded-md bg-rose-500/10 px-2 py-1 text-rose-700 group-data-[theme=dark]/theme:text-rose-300">فوری</span>}{flags.overdue && <span className="rounded-md bg-rose-500/10 px-2 py-1 text-rose-700 group-data-[theme=dark]/theme:text-rose-300">معوق</span>}{flags.dueSoon && <span className="rounded-md bg-amber-500/10 px-2 py-1 text-amber-700 group-data-[theme=dark]/theme:text-amber-300">مهلت نزدیک</span>}{flags.myReferral && <span className="rounded-md bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]">پاسخ لازم</span>}</div></button>;})}{!rows.length && <p className={`p-8 text-center text-sm ${muted}`}>نامه‌ای مطابق این فیلترها نیست.</p>}</div>
          </section>
          <section ref={detailRef} tabIndex={-1} aria-label="جزئیات نامه" className={`${cardClass} space-y-4 p-4 outline-none md:col-span-2 xl:col-span-1 sm:p-5`}>
            {loadingLetter && <p role="status" className={muted}>در حال دریافت متن نامه…</p>}{!selected ? <div className="grid min-h-60 content-center justify-items-center gap-3 text-center"><FileText size={36} className="text-[var(--muted)]"/><h2 className="font-bold">یک نامه انتخاب کنید</h2><p className={`text-sm ${muted}`}>متن، اقدامات و مسیر گردش اینجا نمایش داده می‌شوند.</p></div> : <>
              <header className="space-y-3 border-b border-[var(--border)] pb-4"><div className="flex items-start justify-between gap-2"><span className={`rounded-md px-2 py-1 text-xs ${statusClass(selected.status)}`}>{statusText(selected.status)}</span><div className="flex gap-2"><button type="button" disabled={printingId!==null || disabled} className={secondaryButton} onClick={()=>void handlePrint(selected.id)}><Printer size={16}/> چاپ</button><button type="button" disabled={disabled} aria-label="بستن نامه" className={secondaryButton} onClick={()=>{setSelected(null);setActionForm(null);}}><X size={16}/></button></div></div><h2 className="break-words text-lg font-black [overflow-wrap:anywhere]">{selected.subject}</h2>{selectedMeta && <p className={`text-xs ${muted}`}>{formatDateTime(selectedMeta.createdAt)} · {selectedMeta.priority==="URGENT"?"فوری":"عادی"}</p>}</header>
              {!currentSnapshot && <p role="status" className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">نسخه فهرست و جزئیات همسان نیست؛ برای اقدام، کارتابل را به‌روزرسانی کنید.</p>}
              {currentSnapshot && selectedFlags?.reviewer && selectedFlags.waiting && <p className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">تا دریافت پاسخ نهایی همه پاراف‌های الزامی، اقدام نهایی ممکن نیست.</p>}
              {currentSnapshot && selectedMeta && selectedFlags?.canDecide && <div className="flex flex-wrap gap-2"><button type="button" disabled={disabled} className={primaryButton} onClick={()=>void startAction(selectedMeta,"PARALLEL")}><GitBranch size={16}/> پاراف چندگیرنده‌ای</button><button type="button" disabled={disabled} className={secondaryButton} onClick={()=>void startAction(selectedMeta,"REFER")}>ارجاع به واحد دیگر</button><button type="button" disabled={disabled} className={secondaryButton} onClick={()=>void startAction(selectedMeta,"REPLY_AND_CLOSE")}>پاسخ نهایی و خاتمه</button><button type="button" disabled={disabled} className={secondaryButton} onClick={()=>void startAction(selectedMeta,"APPROVE_AND_FORWARD")}><CheckCheck size={15}/> تأیید و ارجاع به مافوق</button><button type="button" disabled={disabled} className={secondaryButton} onClick={()=>void startAction(selectedMeta,"CLOSE_AT_TOP")}><ShieldCheck size={15}/> خاتمه در رأس</button><button type="button" disabled={disabled} className={`${secondaryButton} text-rose-700 group-data-[theme=dark]/theme:text-rose-300`} onClick={()=>void startAction(selectedMeta,"REJECT")}><XCircle size={15}/> رد نامه</button></div>}
              {currentSnapshot && selectedFlags?.canDecide && actionForm?.letter.id===selected.id && actionForm.letter.version===selected.version && <section aria-label="ثبت پاراف یا پاسخ" className="space-y-3 rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-3"><div className="flex items-center justify-between gap-2"><h3 className="font-bold">{decisionLabels[actionForm.decision]}</h3><button type="button" disabled={disabled} className={secondaryButton} onClick={()=>setActionForm(null)}>بستن</button></div>{(actionForm.decision === "PARALLEL" || actionForm.decision === "REFER") && !targets.length && <p className="text-xs text-[var(--muted)]">گیرنده مجاز در فهرست موجود نیست. زنجیره انتصاب و مجوز ارجاع را بررسی کنید.</p>}{actionForm.decision==="PARALLEL" ? <ParallelReferralForm key={actionForm.letter.id} targets={targets} busy={disabled} onCancel={()=>setActionForm(null)} onSubmit={targets=>{void parallelAction(actionForm.letter.id,{kind:"CREATE",expectedVersion:actionForm.letter.version,assignmentId:actionForm.letter.currentReviewerAssignmentId,targets});}}/> : <>{actionForm.decision==="REFER" && <label className="block text-sm">گیرنده<select className={inputClass} value={targetId} onChange={e=>setTargetId(e.target.value)}><option value="">انتخاب کنید</option>{targets.map(t=><option key={t.id} value={t.id}>{t.organizationUnit.name} — {t.user.fullName} — {t.responsibilityTitle||"مسئولیت سازمانی"}</option>)}</select></label>}<label className="block text-sm">{noteRequired(actionForm.decision)?"متن الزامی":"توضیح اقدام (اختیاری)"}<textarea className={inputClass} rows={4} maxLength={5000} value={actionNote} onChange={e=>setActionNote(e.target.value)}/></label><button type="button" disabled={disabled||(noteRequired(actionForm.decision)&&!actionNote.trim())||(actionForm.decision==="REFER"&&!targetId)} className={primaryButton} onClick={()=>void decide(actionForm.letter,actionForm.decision,actionNote,actionForm.decision==="REFER"?targetId:undefined)}>ثبت نهایی</button></>}</section>}
              <div className="flex gap-2 border-b border-[var(--border)] pb-2"><button type="button" aria-pressed={detailTab==="body"} onClick={()=>setDetailTab("body")} className={`${secondaryButton} ${detailTab==="body"?"!bg-[var(--accent-soft)] !text-[var(--accent)]":""}`}>متن و پاراف‌ها</button><button type="button" aria-pressed={detailTab==="history"} onClick={()=>setDetailTab("history")} className={`${secondaryButton} ${detailTab==="history"?"!bg-[var(--accent-soft)] !text-[var(--accent)]":""}`}><Clock3 size={16}/> مسیر گردش</button></div>
              <div hidden={detailTab!=="body"} className="space-y-4"><p className="whitespace-pre-wrap break-words rounded-xl bg-[var(--bg-secondary)] p-4 text-sm leading-8 [overflow-wrap:anywhere]">{selected.body}</p><OfficeRecordLinks key={`letter:${selected.id}:${selected.version}`} type="letter" id={selected.id}/><ParallelReferralList key={selected.id} referrals={selected.referrals} activeAssignmentIds={assignments.map(a=>a.id)} busy={disabled} onReply={currentSnapshot && selected.status==="PENDING" ? (referralId,note,kind)=>parallelAction(selected.id,{kind,expectedVersion:selected.version,referralId,note}):undefined}/></div>{detailTab==="history" && <ol className="space-y-0">{selected.actions.map(action=><li key={action.id} className="relative border-r border-[var(--border)] pb-5 pr-5 last:pb-0"><span aria-hidden="true" className="absolute -right-1.5 top-1 size-3 rounded-full border-2 border-[var(--surface-strong)] bg-[var(--accent)]"/><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{actionText(action.action)}</strong><time dateTime={action.createdAt} className={`text-xs ${muted}`}>{formatDateTime(action.createdAt)}</time></div>{action.note && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-[var(--bg-secondary)] p-3 text-sm leading-7 [overflow-wrap:anywhere]">{action.note}</p>}</li>)}{!selected.actions.length && <li className={muted}>گردشی ثبت نشده است.</li>}</ol>}
            </>}
          </section>
        </div>
      </>}
            {/* Compose modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setComposeOpen(false);
            }
          }}
        >
          <section
            ref={composeRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="compose-letter-title"
            className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[var(--text)] backdrop-blur-2xl shadow-[0_30px_100px_rgba(0,0,0,0.35)] sm:p-7   "
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-5 ">
              <div className="flex items-center gap-3">
                <div className="flex size-11 items-center justify-center rounded-xl bg-blue-500/10 text-[var(--accent)] ">
                  <FilePlus2 size={22} />
                </div>
                <div>
                  <p className="mb-1 text-xs text-[var(--accent)] ">
                    ایجاد مکاتبه
                  </p>
                  <h2
                    id="compose-letter-title"
                    className="text-lg font-black"
                  >
                    نامه جدید
                  </h2>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setComposeOpen(false)}
                className={secondaryButton}
                aria-label="بستن پنجره نامه جدید"
              >
                <X size={18} />
              </button>
            </div>
            {error && <p role="alert" className="mt-3 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-700 group-data-[theme=dark]/theme:text-rose-300">{error}</p>}
            <form onSubmit={send} className="mt-5 space-y-5">
              <label className="block text-sm font-medium">
                مسئولیت فرستنده
                <select
                  className={inputClass}
                  value={assignmentId}
                  onChange={(event) => { setAssignmentId(event.target.value); setError(""); }}
                  required
                >
                  {assignments.map((assignment) => (
                    <option
                      key={assignment.id}
                      value={assignment.id}
                    >
                      {assignment.organizationUnit.name} -{" "}
                      {assignment.responsibilityTitle ||
                        "مسئولیت سازمانی"}
                    </option>
                  ))}
                </select>
              </label>
              {assignmentId && !assignments.find(a => a.id === assignmentId)?.managerAssignmentId && <p role="status" className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-sm">برای این مسئولیت مدیر مستقیم تعریف نشده است. مدیر مستقیم را در انتصاب کارکنان مشخص کنید.</p>}
              <label className="block text-sm font-medium">
                موضوع
                <input
                  className={inputClass}
                  value={subject}
                  maxLength={200}
                  onChange={(event) =>
                    setSubject(event.target.value)
                  }
                  required
                />
              </label>
              <label className="block text-sm font-medium">
                متن نامه
                <textarea
                  className={`${inputClass} min-h-44 resize-y leading-8`}
                  value={body}
                  maxLength={20000}
                  onChange={(event) =>
                    setBody(event.target.value)
                  }
                  required
                />
              </label>
              <label className="block text-sm font-medium">
                اولویت
                <select
                  className={inputClass}
                  value={priority}
                  onChange={(event) =>
                    setPriority(
                      event.target.value as "NORMAL" | "URGENT"
                    )
                  }
                >
                  <option value="NORMAL">عادی</option>
                  <option value="URGENT">
                    فوری (حداکثر ۲ نامه در ماه شمسی)
                  </option>
                </select>
              </label>
              <div className="flex flex-wrap justify-end gap-3 border-t border-[var(--border)] pt-5 ">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setComposeOpen(false)}
                  className={secondaryButton}
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={busy || !assignmentId || !assignments.find(a => a.id === assignmentId)?.managerAssignmentId}
                  className={primaryButton}
                >
                  <Send size={17} />
                  {busy ? "در حال ارسال..." : "ارسال به مدیر مستقیم"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
