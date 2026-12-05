"use client";

import { productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { projectTransferCustody } from "@/modules/production/transfer-custody-policy";
import { packGuide, operatorUnit } from "@/modules/production/operator-workspace-view";
import { ArrowRight, CheckCircle2, ScanQrCode } from "lucide-react";

type Station = {
  id: string; sequence: number; status: string;
  inputQuantity: string; inputUnit: string; outputUnit: string;
  goodQuantity: string | null; rejectedQuantity: string | null; notes: string | null;
  routingStep: { operationName: string; operatorReview: boolean; requiresQC: boolean };
  assignment: { operatorUserId: string; machine: { name: string; code: string } };
};
type Scan = {
  kitId: string; qrCode: string; sequence: number; orderNumber: string; targetFinishedPieces: number;
  isOperator: boolean; isSupervisor: boolean; isSender: boolean; canSend: boolean; peerAssignmentId: string | null; current: Station | null;
  nextStep: { id: string; sequence: number; operationName: string; workCenterCode: string | null;
    inputUnit: string | null; outputUnit: string | null; incomingMultiplier: string | null } | null;
  assignments: { id: string; machine: { name: string; code: string }; operator: { fullName: string } }[];
  nextInput: { quantity: string | null; unit: string } | null;
  blockedReason: string | null; completed: boolean;
  custody?: ReturnType<typeof projectTransferCustody> | null;
  quality?: {state: "RELEASED" | "HELD" | "PENDING" | "OPTIONAL"; goodQuantity: string | null; rejectedQuantity: string | null} | null;
};
type Envelope<T> = { success: boolean; data: T; error?: string };
const units = ["PIECE", "METER", "KILOGRAM", "GRAM", "LITER", "BOX", "ROLL", "SET"];
const control = "w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const btn = "w-full sm:w-auto rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";

async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(path, {
    method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined, cache: "no-store", credentials: "same-origin",
  });
  const json = await response.json() as Envelope<T>;
  if (!response.ok || !json.success) throw new Error(json.error ?? "درخواست ناموفق بود.");
  return json.data;
}

export default function StationScanClient() {
  const params = useSearchParams();
  const initial = params.get("code") ?? "";
  const [code, setCode] = useState(initial);
  const [scan, setScan] = useState<Scan | null>(null);
  const [good, setGood] = useState("");
  const [reject, setReject] = useState("0");
  const [note, setNote] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [firstQuantity, setFirstQuantity] = useState("");
  const [firstUnit, setFirstUnit] = useState("");
  const [outputUnit, setOutputUnit] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const load = useCallback(async (value: string) => {
    if (!value.trim()) return;
    const id = ++requestId.current;
    setLoading(true); setScan(null); setError("");
    try {
      const data = await api<Scan>(`/api/production/execution/scan?code=${encodeURIComponent(value.trim())}`);
      if (id !== requestId.current) return;
      setScan(data);
      setCode(data.qrCode);
      setGood(data.peerAssignmentId && !data.isSupervisor ? "" : data.current?.goodQuantity ?? "");
      setReject(data.peerAssignmentId && !data.isSupervisor ? "" : data.current?.rejectedQuantity ?? "0");
      setNote("");
      setAssignmentId(data.assignments.length === 1 ? data.assignments[0].id : "");
      setOutputUnit(data.nextStep?.outputUnit ?? "");
      setFirstQuantity("");
      setFirstUnit(data.nextStep?.inputUnit ?? "");
      setError("");
    } catch (e) {
      if (id !== requestId.current) return;
      setScan(null);
      setError(e instanceof Error ? e.message : "QR معتبر نیست.");
    } finally { if (id === requestId.current) setLoading(false); }
  }, []);
  useEffect(() => { void Promise.resolve().then(() => load(initial)); }, [initial, load]);

  async function submit(action: "accept" | "submit" | "verify" | "advance" | "peer-verify") {
    if (!scan || busy || loading) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (action === "advance") {
        if (!scan.nextStep) throw new Error("مرحله بعدی آماده نیست.");
        const inputUnit = scan.nextInput?.unit ?? scan.nextStep.inputUnit ?? firstUnit;
        const inputQuantity = scan.nextInput?.quantity ?? firstQuantity;
        const nextOutputUnit = scan.nextStep.outputUnit ?? outputUnit;
        if (!inputUnit || !inputQuantity || !nextOutputUnit || !assignmentId) throw new Error("دستگاه، مقدار و واحدهای عملیات باید مشخص باشند.");
        await api("/api/production/execution/handoffs", {
          kitId: scan.kitId, routingStepId: scan.nextStep.id, assignmentId, qrCode: scan.qrCode,
          inputUnit, inputQuantity, outputUnit: nextOutputUnit,
        });
      } else {
        if (!scan.current) throw new Error("مرحله فعالی یافت نشد.");
        const payload = action === "accept" ? { qrCode: scan.qrCode } :
          action === "submit" ? { qrCode: scan.qrCode, goodQuantity: good, rejectedQuantity: reject, notes: note } :
          action === "peer-verify" ? { qrCode: scan.qrCode, assignmentId: scan.peerAssignmentId, goodQuantity: good, rejectedQuantity: reject } :
          { goodQuantity: good, rejectedQuantity: reject, notes: note };
        await api(`/api/production/execution/handoffs/${scan.current.id}/${action}`, payload);
      }
      setMessage(action === "peer-verify" ? "شمارش تأیید شد. پس از تأیید گزارش مواد و ارسال توسط اپراتور مبدأ، برای دریافت دوباره QR را اسکن کن." : "عملیات ثبت شد؛ وضعیت پک به‌روزرسانی شد.");
      if (action === "peer-verify" && !scan.isSupervisor && !scan.isOperator) { setScan(null); } else { await load(scan.qrCode); }
    } catch (e) { setError(e instanceof Error ? e.message : "عملیات ناموفق بود."); }
    finally { setBusy(false); }
  }

  const current = scan?.current;
  const guide = scan ? packGuide(scan) : null;
  const qcBlocked = scan?.quality?.state === "PENDING" || scan?.quality?.state === "HELD";
  const reviewerHasChanged = Boolean(current && (good !== (current.goodQuantity ?? "") || reject !== (current.rejectedQuantity ?? "0")));
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <header className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link href="/production/stations" className="inline-flex items-center gap-2 text-xs text-blue-100"><ArrowRight size={16}/> میز کار ایستگاه‌ها</Link>
      <h1 className="mt-3 flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><ScanQrCode size={22}/> کار با پک تولید</h1>
      <p className="mt-2 text-sm text-blue-100">QR روی پک را با دوربین گوشی باز کن یا کد آن را اینجا وارد کن.</p>
      <details className="mt-3 text-xs leading-6 text-blue-100"><summary className="cursor-pointer font-bold">قواعد انتقال و برنامه مصوب</summary><p>از تحویل انبار تا آخرین ایستگاه از یک QR استفاده می‌شود. فقط حساب‌های مجاز می‌توانند تحویل یا خروجی را ثبت و تأیید کنند. برای دستور دارای نسخه مصوب APS، مقصد و زمان پذیرش باید مطابق برنامه باشد؛ ثبت خروجی عملیات آغازشده از این کنترل مستثنا است.</p></details>
    </header>
    <section className="space-y-3 p-3 sm:p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm">
      <label className="block text-xs min-w-0 max-w-full" htmlFor="pack-qr">کد پک (KIT)</label>
      <form className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] min-w-0" onSubmit={e=>{e.preventDefault();if(!busy&&!loading) {setMessage("");void load(code);}}}>
        <input id="pack-qr" dir="ltr" autoComplete="off" spellCheck={false} disabled={busy || loading} placeholder="KIT-..." className={`${control} min-w-0 flex-1`} value={code} onChange={e => { setCode(e.target.value); setScan(null); setMessage(""); }} />
        <button type="submit" disabled={busy || loading || !code.trim()} className={btn}>{loading ? "در حال بررسی…" : "بررسی پک"}</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-600 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
      {message && <p role="status" className="flex items-center gap-2 text-sm text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300"><CheckCircle2 size={16}/>{message}</p>}
    </section>
    {scan && <section className="space-y-4 p-3 sm:p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm">
      {guide && <div role="status" className={`rounded-xl border p-4 ${guide.tone === "wait" ? "border-amber-300 bg-amber-50 text-amber-900 group-data-[theme=dark]/theme:bg-amber-950/40 group-data-[theme=dark]/theme:text-amber-200" : "border-[var(--prd-border)] bg-[var(--prd-soft)]"}`}><p className="text-xs font-semibold">اقدام بعدی</p><h2 className="mt-1 text-lg font-black">{guide.title}</h2><p className="mt-1 text-sm leading-6">{guide.detail}</p></div>}
      <h2 className="font-bold leading-7 [overflow-wrap:anywhere]">سفارش {scan.orderNumber} — پک {scan.sequence} (هدف: {scan.targetFinishedPieces} محصول)</h2>
      <details className="text-xs text-[var(--prd-muted)]"><summary className="cursor-pointer">شناسه ثابت پک</summary><code dir="ltr" className="block break-all py-2">{scan.qrCode}</code></details>
      {scan.custody ? <section className="space-y-3 rounded-xl border border-[var(--prd-border)] p-3 min-w-0">
        <h3 className="font-bold">مسئولیت ثبت‌شده پک و مواد</h3>
        <div className="grid gap-2 sm:grid-cols-2 text-sm">
          <div className="rounded-lg bg-[var(--prd-soft)] p-3"><p className="text-xs text-[var(--prd-muted)]">آخرین تحویل‌گیرنده ثبت‌شده در خط</p><p className="mt-1 font-bold">{scan.custody.holder}</p></div>
          {scan.custody.pending && <div className="rounded-lg bg-[var(--prd-soft)] p-3"><p className="text-xs text-[var(--prd-muted)]">مقصد در انتظار تأیید دریافت</p><p className="mt-1 font-bold">{scan.custody.pending}</p></div>}
        </div>
        <p className="text-xs text-[var(--prd-muted)]">زمان آخرین دریافت ثبت‌شده: <time dateTime={scan.custody.confirmedAt}>{new Date(scan.custody.confirmedAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}</time></p>
        <p className="text-xs leading-6 text-[var(--prd-muted)]">تا تأیید دریافت مقصد، مسئولیت انتقال به تحویل‌گیرنده قبلی تعلق دارد. این اطلاعات آخرین ثبت سیستم است، نه موقعیت فیزیکی لحظه‌ای.</p>
        <p className="text-sm font-bold">مانده طبق {scan.custody.verifiedStages ? `${scan.custody.verifiedStages} گزارش تأییدشده مواد` : "تحویل اولیه انبار"}</p>
        <p className="text-xs leading-6 text-[var(--prd-muted)]">مانده محاسباتی در زمان آخرین تأیید، نه شمارش زنده یا موجودی آزاد انبار. مصرف ثبت‌نشده یا برگشت فیزیکی را شامل نمی‌شود.</p>
        <p className="text-xs text-[var(--prd-muted)]">زمان آخرین شواهد مواد: <time dateTime={scan.custody.materialAt}>{new Date(scan.custody.materialAt).toLocaleString("fa-IR", { timeZone: "Asia/Tehran" })}</time></p>
        {scan.custody.returnState && <p className="text-sm font-medium">آخرین سند برگشت مواد: {scan.custody.returnState === "RECEIVED" ? "دریافت‌شده در انبار" : scan.custody.returnState === "REQUESTED" ? "در انتظار دریافت انبار" : "ردشده"}؛ اعداد زیر سابقه قبل از برگشت هستند.</p>}
        {scan.custody.receiptState && <p className="text-sm font-medium">آخرین رسید محصول: {({REQUESTED:"درخواست‌شده",REJECTED:"ردشده",RECEIVED:"دریافت‌شده",APPROVED:"تأیید کیفیت",BLOCKED:"مسدود"} as Record<string,string>)[scan.custody.receiptState] ?? "نامشخص"}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {scan.custody.lines.map(line => <div key={line.id} className="rounded-lg border border-[var(--prd-border)] p-3 text-sm min-w-0">
            <p className="font-bold">{line.name}</p><p className="text-xs text-[var(--prd-muted)]">{line.sku} / بچ {line.batch}</p>
            <p className="mt-2">تحویل اولیه: {line.allocated} {operatorUnit(line.unit)}</p>
            <p className="font-semibold">مانده تأییدشده: {line.remaining} {operatorUnit(line.unit)}</p>
          </div>)}
        </div>
      </section> : <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800 group-data-[theme=dark]/theme:bg-amber-950/40 group-data-[theme=dark]/theme:text-amber-300">تطبیق تاریخچه تحویل و مانده مواد ممکن نشد؛ مقدار نامعتبر نمایش داده نمی‌شود. مسئول شیفت باید شواهد را بررسی کند.</p>}
      {current ? <div className="space-y-3 rounded-xl border p-3 border-[var(--prd-border)] min-w-0">
        <h3 className="font-bold">ایستگاه {current.sequence}: {current.routingStep.operationName}</h3>
        <p className="text-sm">دستگاه: {current.assignment.machine.name} — ورودی: {current.inputQuantity} {operatorUnit(current.inputUnit)}</p>
        <p className="rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] p-3 text-sm">وضعیت: <strong>{current.status === "OFFERED" ? "منتظر تأیید دریافت" : current.status === "ACCEPTED" ? "در اختیار اپراتور؛ آماده ثبت خروجی" : current.status === "SUBMITTED" ? "خروجی ثبت شده؛ منتظر بررسی" : current.status === "VERIFIED" ? "خروجی تأییدشده" : current.status}</strong></p>
        {current.status === "SUBMITTED" && scan.quality && <div className="space-y-1 rounded-lg border p-3 text-sm border-[var(--prd-border)] min-w-0">
          <p>{scan.quality.state === "PENDING" ? "در انتظار بازرسی مستقل کیفیت" : scan.quality.state === "HELD" ? "پک در توقف کنترل کیفیت؛ بازرسی مجدد لازم است." : scan.quality.state === "RELEASED" ? `بازرسی قبول شده: ${scan.quality.goodQuantity} سالم / ${scan.quality.rejectedQuantity} ضایعات. تأیید مقدار همچنان لازم است.` : "بازرسی اختیاری است؛ اگر انجام شود، نتیجه مردود مانع تأیید خواهد شد."}</p>
        </div>}
        {scan.isSender && current.status === "OFFERED" && <p className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">ارسال ثبت شده است؛ تا تأیید دریافت در مقصد، مسئولیت انتقال با فرستنده باقی می‌ماند.</p>}
        {scan.isOperator && current.status === "OFFERED" &&
          <button disabled={busy} className={btn} onClick={() => void submit("accept")}>تأیید دریافت کامل مقدار ورودی نمایش‌داده‌شده</button>}
        {scan.isOperator && current.status === "ACCEPTED" && <div className="space-y-3 min-w-0">
          <h4 className="font-bold">ثبت خروجی توسط اپراتور</h4>
          <div className="grid gap-3 md:grid-cols-2 min-w-0">
            <label className="space-y-1 text-xs min-w-0 max-w-full">خروجی سالم ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={good} onChange={e => setGood(e.target.value)}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">ضایعات ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={reject} onChange={e => setReject(e.target.value)}/></label>
          </div>
          <textarea className={control} placeholder="توضیحات خروجی" disabled={busy} value={note} onChange={e => setNote(e.target.value)}/>
          <button disabled={busy || !good} className={btn} onClick={() => void submit("submit")}>ثبت اتمام کار</button>
        </div>}
        {scan.peerAssignmentId && !scan.isSupervisor && current.status === "SUBMITTED" && <div className="space-y-3 min-w-0">
          <h4 className="font-bold">کنترل خروجی توسط اپراتور ایستگاه بعدی</h4>
          <p className="text-xs text-[var(--prd-muted)]">مقادیر را مستقل شمارش کن. در صورت مغایرت، مسئول شیفت باید بررسی کند. این تأیید هنوز به معنی دریافت پک نیست.</p>
          <label className="block text-xs min-w-0 max-w-full">شمارش سالم ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={good} onChange={e => setGood(e.target.value)}/></label>
          <label className="block text-xs min-w-0 max-w-full">شمارش ضایعات ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={reject} onChange={e => setReject(e.target.value)}/></label>
          <button disabled={busy || qcBlocked || !good.trim() || !reject.trim()} className={btn} onClick={() => void submit("peer-verify")}>تأیید مستقل شمارش</button>
        </div>}
        {scan.isSupervisor && current.status === "SUBMITTED" && <div className="space-y-3 min-w-0">
          <h4 className="font-bold">کنترل فیزیکی خروجی توسط مسئول شیفت</h4>
          <p className="text-xs text-[var(--prd-muted)]">مقادیر را بررسی کن. در صورت اختلاف اصلاح کن و علت را ثبت کن؛ مقدار اولیه در سابقه حسابرسی حفظ می‌شود.</p>
          <div className="grid gap-3 md:grid-cols-2 min-w-0">
            <label className="space-y-1 text-xs min-w-0 max-w-full">خروجی سالم نهایی ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={good} onChange={e => setGood(e.target.value)}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">ضایعات نهایی ({operatorUnit(current.outputUnit)})<input className={control} inputMode="decimal" disabled={busy} value={reject} onChange={e => setReject(e.target.value)}/></label>
          </div>
          <textarea className={control} placeholder={reviewerHasChanged ? "علت اصلاح (الزامی)" : "یادداشت تأیید"} disabled={busy} value={note} onChange={e => setNote(e.target.value)}/>
          <button disabled={busy || qcBlocked || !good || (reviewerHasChanged && !note.trim())} className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)]" onClick={() => void submit("verify")}>تأیید خروجی کنترل‌شده</button>
        </div>}
        {scan.isOperator && current.status === "SUBMITTED" && <p className="text-sm text-[var(--prd-muted)]">{current.routingStep.operatorReview && !current.routingStep.requiresQC ? "اپراتور مقصد باید خروجی را با QR کنترل کند یا مسئول شیفت در صورت مغایرت آن را بررسی کند." : "تأیید خروجی توسط مسئول شیفت لازم است."} پس از آن گزارش مصرف مواد باید تأیید شود.</p>}
        {current.status === "VERIFIED" && <p className="flex items-center gap-2 text-sm text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300"><CheckCircle2 size={16}/> خروجی این ایستگاه تأیید شده است.</p>}
      </div> : <p className="text-sm">پک هنوز وارد اولین ایستگاه نشده است.</p>}
      {scan.blockedReason && <div className="space-y-2 rounded-lg bg-amber-50 group-data-[theme=dark]/theme:bg-amber-950/40 p-3 text-sm text-amber-800 group-data-[theme=dark]/theme:text-amber-300 min-w-0"><p>{scan.blockedReason}</p>{scan.blockedReason.includes("گزارش مصرف") && <Link className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2" href="/production/consumption">مشاهده گزارش مصرف و مانده</Link>}</div>}
      {scan.canSend && scan.nextStep && <div className="space-y-3 rounded-xl border p-4 border-[var(--prd-border)] min-w-0">
        <h3 className="font-bold">مرحله بعدی طبق مسیر تأییدشده: {scan.nextStep.sequence} — {scan.nextStep.operationName}</h3>
        <p className="text-xs text-[var(--prd-muted)]">تحویل اول با مسئول دریافت انبار است؛ انتقال‌های بعدی با اپراتور مبدأ و دریافت با اپراتور مقصد انجام می‌شود. هیچ QR جدیدی صادر نمی‌شود.</p>
        <label className="block space-y-1 text-xs min-w-0 max-w-full">دستگاه و اپراتور
          <select className={control} disabled={busy} value={assignmentId} onChange={e => setAssignmentId(e.target.value)}>
            <option value="">انتخاب دستگاه و اپراتور</option>
            {scan.assignments.map(a => <option key={a.id} value={a.id}>{a.machine.name} — {a.operator.fullName}</option>)}
          </select>
        </label>
        {scan.nextInput ? <p className="text-sm">ورودی انتقالی تأییدشده: {scan.nextInput.quantity} {operatorUnit(scan.nextInput.unit)}</p> :
          <div className="grid gap-3 md:grid-cols-2 min-w-0">
            <label className="space-y-1 text-xs min-w-0 max-w-full">مقدار ورودی اولین ایستگاه<input className={control} inputMode="decimal" disabled={busy} value={firstQuantity} onChange={e => setFirstQuantity(e.target.value)}/></label>
            <label className="space-y-1 text-xs min-w-0 max-w-full">واحد ورودی<select className={control} value={scan.nextStep.inputUnit ?? firstUnit} disabled={busy || Boolean(scan.nextStep.inputUnit)} onChange={e => setFirstUnit(e.target.value)}><option value="">انتخاب واحد</option>{units.map(u => <option key={u} value={u}>{operatorUnit(u)}</option>)}</select></label>
          </div>}
        <label className="block space-y-1 text-xs min-w-0 max-w-full">واحد خروجی عملیات بعدی
          <select className={control} value={scan.nextStep.outputUnit ?? outputUnit} disabled={busy || Boolean(scan.nextStep.outputUnit)} onChange={e => setOutputUnit(e.target.value)}>
            <option value="">انتخاب و تأیید واحد خروجی</option>{units.map(u => <option key={u} value={u}>{operatorUnit(u)}</option>)}
          </select>
        </label>
        <p className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">{scan.nextStep.inputUnit && scan.nextStep.outputUnit
          ? "واحدها از نسخه مصوب مسیر محصول گرفته شده‌اند. انتقال بین واحدهای متفاوت فقط با ضریب دقیق مصوب مجاز است."
          : "این سفارش از مسیر قدیمی بدون واحدهای مصوب استفاده می‌کند؛ واحدها باید دستی کنترل شوند."}</p>
        <button className={btn} disabled={busy || !assignmentId || !(scan.nextStep.outputUnit ?? outputUnit) || (!scan.nextInput && (!(scan.nextStep.inputUnit ?? firstUnit) || !firstQuantity)) || !scan.assignments.length} onClick={() => void submit("advance")}>ثبت انتقال به مرحله بعد با همین QR</button>
      </div>}
      {scan.completed && <p className="flex items-center gap-2 text-sm text-emerald-700 group-data-[theme=dark]/theme:text-emerald-300"><CheckCircle2 size={16}/> آخرین مرحله مسیر تأیید شده و پک به انتهای مسیر رسیده است.</p>}
    </section>}
  </main>;
}
