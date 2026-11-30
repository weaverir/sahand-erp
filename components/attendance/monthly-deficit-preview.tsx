"use client";

import { candidateBlockerLabels, finalCandidateCsv } from "@/modules/attendance/monthly-final-candidate-view";
import { SpecialOvertimePanel } from "@/components/attendance/special-overtime-panel";
import { WorktimeCalendarGrid } from "@/components/attendance/worktime-calendar";
import { ScheduledOvertimePanel } from "@/components/attendance/scheduled-overtime-panel";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { exactDurationLabel, parseDeficitPreview, parsePreviewDirectory, reconciliationLabels, summarizeDeficitPreview, type DeficitPreview, type PreviewDirectory, type PreviewEmployee } from "@/modules/attendance/deficit-preview-view";

const actionStyle = "rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium hover:border-sky-500 disabled:opacity-50 group-data-[theme=dark]/theme:border-white/20";
const dateFormat = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium" });
const stampFormat = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat("fa-IR");
const labels = { CALCULATED: "محاسبه‌شده (موقت)", NO_OBLIGATION: "بدون موظفی", NOT_ELAPSED: "شیفت هنوز پایان نیافته", REVIEW_REQUIRED: "نیازمند بررسی" };
function Duration({ value }: { value: number }) {
  return <span dir="ltr" className="inline-block tabular-nums">{exactDurationLabel(value)}</span>;
}
export function UnifiedWorkResult({ preview, employee, periodId }: { preview: DeficitPreview; employee?: PreviewEmployee; periodId?: string }) {
  if (!preview.unified) return <p role="status" className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">جمع‌بندی یکپارچه در دسترس نیست؛ پیش‌نمایش قبلی بدون تغییر نمایش داده می‌شود.</p>;
  const {summary:s,issues}=preview.unified;
  const metrics = [["موظفی مبدأ شیفت",s.origin.required],["مرخصی پوشش‌دهنده",s.origin.approvedLeave],["جبران کسری",s.origin.compensated],["کسری باقی‌مانده",s.origin.remainingDeficit],["اضافه‌کاری عادی دارای تصمیم معتبر",s.ordinary.approved],["اضافه‌کاری عادی در انتظار تصمیم",s.ordinary.pending]] as const;
  const kinds = [["REGULAR","عادی"],["FRIDAY","جمعه"],["OFFICIAL_HOLIDAY","تعطیل رسمی"],["REST_DAY","استراحت"]] as const;
  return <section aria-label="جمع‌بندی یکپارچه کارکرد" className="space-y-3 rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10">
    <header><h4 className="font-semibold">جمع‌بندی یکپارچه کارکرد (موقت)</h4><p className="text-xs">گزارش تشخیصی؛ نه کارکرد قطعی، مجوز بستن ماه یا مبنای حقوق. موظفی بر اساس مبدأ شیفت و حضور بر اساس تاریخ واقعی محاسبه شده‌اند. این دو جمع با هم جمع نمی‌شوند.</p></header>
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{metrics.map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10"><p className="text-xs">{label}</p><p className="mt-1 text-lg font-semibold"><Duration value={value}/></p></div>)}</div>
    <p role="status" className="text-xs">روزهای دارای موظفی محاسبه‌شده: {numberFormat.format(s.origin.calculatedDays)}؛ روزهای نیازمند بررسی: {numberFormat.format(s.origin.unresolvedDays)}؛ رکوردهای نامعتبر: {numberFormat.format(s.unresolvedRecords)}؛ رکوردهای پایان‌نیافته: {numberFormat.format(s.notElapsedRecords)}. {s.periodElapsed ? "بازه ماه پایان یافته است." : "ماه هنوز پایان نیافته است."}</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-right text-xs"><caption className="text-right font-medium mb-2">حضور واقعی به تفکیک نوع روز (فقط شواهد محاسبه‌شده)</caption><thead><tr>{["نوع روز","حضور","کار خالص","شب‌کاری خالص","خارج شیفت","تعیین تکلیف عادی بدون شیفت","تعیین تکلیف اضافه‌کاری بدون شیفت","اضافه‌کاری ویژه پیشنهادی"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{kinds.map(([kind,label])=>{const b=s.civil[kind];return <tr key={kind} className="border-t border-slate-200 group-data-[theme=dark]/theme:border-white/10"><th scope="row" className="p-2">{label}</th>{[b.paidPresence,b.netWork,b.nightNetWork,b.outsideDutyPresence,b.allocatedRegular,b.allocatedOvertime,kind==="REGULAR"?(s.carryRegularPending??0):s.specialPending[kind]].map((v,i)=><td key={i} className="p-2"><Duration value={v}/></td>)}</tr>;})}</tbody></table></div>
    <p className="text-xs">شب‌کاری بخشی از کار خالص است و دوباره به حضور افزوده نمی‌شود. مقادیر پیشنهادی ساعات ویژه هنوز تأیید نشده‌اند. صفر در جمع یک زیرمجموعه به معنای نبود کارکرد حل‌نشده نیست.</p>
    {preview.finalCandidate ? <FinalCandidateResult preview={preview} employee={employee} periodId={periodId}/> : <p className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">تطبیق نهایی در دسترس نیست؛ ارقام قطعی نیستند.</p>}
    <details open={issues.length>0}><summary className="cursor-pointer text-sm font-medium">مغایرت‌ها: {numberFormat.format(s.reviewIssueCount)} مورد بررسی، {numberFormat.format(s.notElapsedIssueCount)} مورد پایان‌نیافته</summary><div className="mt-2 max-h-72 overflow-auto space-y-2">{issues.length ? issues.map(i=><div key={JSON.stringify([i.code,i.workDate,i.civilDate,i.recordId])} className="rounded-lg border border-slate-200 p-2 text-xs group-data-[theme=dark]/theme:border-white/10"><p className="font-medium">{reconciliationLabels[i.code]}</p><p>تاریخ کاری: {dateFormat.format(new Date(`${i.workDate}T12:00:00Z`))}{i.civilDate && i.civilDate!==i.workDate?` — تاریخ واقعی: ${dateFormat.format(new Date(`${i.civilDate}T12:00:00Z`))}`:""}</p>{i.reasons.length>0&&<p>{i.reasons.join("؛ ")}</p>}</div>):<p className="text-xs">در شواهد فعلی موردی گزارش نشده است؛ این به معنای اجازه بستن ماه نیست.</p>}</div></details>
  </section>;
}
function FinalCandidateResult({ preview, employee, periodId }: { preview: DeficitPreview; employee?: PreviewEmployee; periodId?: string }) {
  const c=preview.finalCandidate, s=preview.unified?.summary;
  if(!c||!s)return null;
  const values=[["عادی",s.ordinary.approved],["بدون شیفت",c.totals.allocatedOvertime],["ویژه",c.totals.specialApproved],["عادی انتقالی",c.carryRegular?.approved??0]] as const;
  function download(){
    if(!c||!s||!employee||!periodId||!preview.rows.length)return;
    const scope={employeeUserId:employee.userId,periodId,fullName:employee.fullName,personnelCode:employee.personnelCode,firstDate:preview.rows[0].workDate,lastDate:preview.rows[preview.rows.length-1].workDate};
    const url=URL.createObjectURL(new Blob([finalCandidateCsv(c,s,scope)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=`worktime-preview-${periodId}-${employee.userId}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section aria-label="تطبیق کارکرد" className="space-y-3 rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">تطبیق تصمیمات اضافه‌کاری (موقت)</h4><button type="button" disabled={!employee||!periodId} className={actionStyle} onClick={download}>خروجی CSV پیش‌نمایش</button></div>
    <p className="text-sm">جمع دارای تصمیم معتبر: <Duration value={c.approvedOvertime}/></p>
    {values.map(([label,value])=><div key={label} className="space-y-1"><div className="flex justify-between text-xs"><span>{label}</span><Duration value={value}/></div><div className="h-2 rounded-full bg-slate-200 group-data-[theme=dark]/theme:bg-white/10"><div className="h-2 rounded-full bg-sky-600" style={{width:`${c.approvedOvertime?100*value/c.approvedOvertime:0}%`}}/></div></div>)}
    <div className="grid grid-cols-2 gap-2 text-xs"><span>شب‌کاری خالص تأیید ویژه: <Duration value={c.totals.specialApprovedNightNet}/></span><span>ساعات ویژه ردشده: <Duration value={c.totals.specialRejected}/></span><span>ساعات ویژه در انتظار تصمیم: <Duration value={c.totals.specialPending}/></span><span>خارج شیفت بدون طبقه‌بندی: <Duration value={c.totals.unclassifiedOutside}/></span></div>
    {s.quantityNightExact && <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-2 group-data-[theme=dark]/theme:border-white/10"><h5 className="font-medium">شب‌کاری خالص قابل اثبات از تصمیمات مقداری</h5><div className="grid grid-cols-2 gap-2">{([["اضافه‌کاری عادی",s.quantityNightExact.ordinary],["کار عادی بدون شیفت",s.quantityNightExact.allocatedRegular],["اضافه‌کاری بدون شیفت",s.quantityNightExact.allocatedOvertime]] as const).map(([label,value])=><span key={label}>{label}: {value===null?"نامشخص؛ نیازمند بررسی":<Duration value={value}/>}</span>)}</div><p>این زیرمجموعه‌ها به حضور یا اضافه‌کاری دوباره افزوده نمی‌شوند و هنوز مبنای پرداخت نیستند.</p></div>}
    {c.boundary && (c.boundary.incomingDuty>0||c.boundary.outgoingDuty>0||c.boundary.incomingOutside>0||c.boundary.outgoingOutside>0) && <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-2 group-data-[theme=dark]/theme:border-white/10"><h5 className="font-medium">تطبیق مرز دو ماه</h5><div className="grid grid-cols-2 gap-2"><span>داخل شیفت از مبدأ ماه قبل: <Duration value={c.boundary.incomingDuty}/></span><span>داخل شیفت خارج از ماه مبدأ: <Duration value={c.boundary.outgoingDuty}/></span><span>مازاد ورودی کل: <Duration value={c.boundary.incomingOutside}/></span><span>مازاد خروجی کل: <Duration value={c.boundary.outgoingOutside}/></span><span>مازاد ورودی بلاتکلیف: <Duration value={c.boundary.incomingOutside-(c.boundary.incomingResolved??0)}/></span><span>مازاد خروجی بلاتکلیف در ماه مقصد: <Duration value={c.boundary.outgoingOutside-(c.boundary.outgoingResolved??0)}/></span></div><p>مازاد انتقالی فقط در ماه مقصد قابل تعیین تکلیف است. این ارقام دوباره به جمع اضافه‌کاری یا موظفی افزوده نمی‌شوند.</p></div>}
    <p className="text-xs">{c.blockers.length?"موانع محاسباتی:" : "در این پیش‌نمایش مانع محاسباتی شناسایی نشده؛ مجوز بستن ماه نیست."}</p>
    {c.blockers.map(b=><p key={b} className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">{candidateBlockerLabels[b]}</p>)}
    {!c.blockers.length && !preview.reviewSnapshotBasis && <p className="text-xs text-amber-700 group-data-[theme=dark]/theme:text-amber-300">نسخه آماده ثبت در دسترس نیست؛ پایان دوره، وضعیت تأیید ترددها و کامل بودن شواهد را بررسی کنید.</p>}
    {!c.blockers.length && preview.reviewSnapshotBasis && employee && periodId && ["OPEN","REOPENED"].includes(preview.periodStatus) && <ReviewSnapshotControl key={`${periodId}:${employee.userId}:${preview.asOf}`} periodId={periodId} employeeUserId={employee.userId} expectedBasis={preview.reviewSnapshotBasis} expected={{required:s.origin.required,compensated:s.origin.compensated,remainingDeficit:s.origin.remainingDeficit,approvedOvertime:c.approvedOvertime,paidPresence:c.totals.paidPresence}}/>}
  </section>;
}
type ReviewMetrics={required:number;compensated:number;remainingDeficit:number;approvedOvertime:number;paidPresence:number};
function ReviewSnapshotControl({periodId,employeeUserId,expected,expectedBasis}:{periodId:string;employeeUserId:string;expected:ReviewMetrics;expectedBasis:{revision:number;evidenceKey:string}}) {
  const [basis,setBasis]=useState<{revision:number;evidenceKey:string;calculatedAt:string}|null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const running=useRef(false);
  async function run(save:boolean){
    if(running.current||(save&&!basis))return;
    running.current=true;setBusy(true);setMessage("");
    try{
      const endpoint="/api/attendance/hr/monthly/review-snapshot";
      const scope={periodId,employeeUserId};
      const response=save?await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...scope,revision:basis!.revision,evidenceKey:basis!.evidenceKey})}):await fetch(`${endpoint}?${new URLSearchParams(scope)}`,{cache:"no-store"});
      const raw:unknown=await response.json();
      if(!raw||typeof raw!=="object")throw Error("پاسخ معتبر نیست.");
      const r=raw as Record<string,unknown>;
      if(!response.ok)throw Error(typeof r.error==="string"?r.error:"عملیات ناموفق بود.");
      const x=r.scope as Record<string,unknown>|null;
      if(r.reviewOnly!==true||r.payrollIntegrated!==false||!x||x.periodId!==periodId||x.employeeUserId!==employeeUserId||typeof r.calculatedAt!=="string"||!Number.isFinite(Date.parse(r.calculatedAt)))throw Error("پاسخ متعلق به کارکرد جاری نیست.");
      if(save){
        if(typeof r.id!=="string"||! /^[a-zA-Z0-9_-]{1,128}$/.test(r.id)||x.periodRevision!==basis!.revision||x.evidenceKey!==basis!.evidenceKey)throw Error("ثبت نسخه قابل تأیید نیست؛ دوباره بررسی کنید.");
        setBasis(null);setMessage(`نسخه تاریخی بازبینی ثبت شد: ${r.id} — هنوز کارکرد قطعی حقوق نیست.`);
      }else{
        const metrics=r.metrics as Record<string,unknown>|null;
        if(!metrics||Object.entries(expected).some(([k,v])=>metrics[k]!==v)||typeof r.revision!=="number"||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.evidenceKey!=="string"||! /^[a-f0-9]{64}$/.test(r.evidenceKey)||r.revision!==expectedBasis.revision||r.evidenceKey!==expectedBasis.evidenceKey)throw Error("کارکرد تغییر کرده است؛ پیش‌نمایش را دوباره دریافت کنید.");
        setBasis({revision:r.revision,evidenceKey:r.evidenceKey,calculatedAt:r.calculatedAt});
      }
    }catch(e){setBasis(null);setMessage(e instanceof Error?e.message:"عملیات ناموفق بود.");}
    finally{running.current=false;setBusy(false);}
  }
  return <div className="space-y-2 rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10"><h5 className="text-sm font-medium">ثبت نسخه بازبینی کارکرد</h5><p className="text-xs">فقط مدیر منابع انسانی؛ نسخه ثبت‌شده تغییرناپذیر است، اما به معنی قفل ماه یا مجوز پرداخت نیست.</p><button type="button" className={actionStyle} disabled={busy} onClick={()=>void run(false)}>بررسی امکان ثبت</button>{basis&&<div className="space-y-2"><p className="text-xs">شواهد در {stampFormat.format(new Date(basis.calculatedAt))} دوباره بررسی شدند. نسخه دوره: {numberFormat.format(basis.revision)}</p><button type="button" className={actionStyle} disabled={busy} onClick={()=>void run(true)}>ثبت نسخه تاریخی بازبینی</button></div>}{message&&<p role="status" className="text-xs break-words">{message}</p>}</div>;
}
export function DeficitPreviewResult({ preview }: { preview: DeficitPreview }) {
  const total = summarizeDeficitPreview(preview.rows);
  const metrics = [ ["تأخیر", total.late], ["تعجیل", total.early], ["کسری میان شیفت", total.internalGap], ["غیبت بخش کامل شیفت", total.missedSegment], ["کسری اولیه", total.uncovered], ["جبران کسری", total.compensated], ["مجموع کسری باقی‌مانده (موقت)", total.remainingDeficit], ["اضافه‌کاری مازاد قابل بررسی", total.remainingCandidateOvertime], ["حضور خارج شیفت نیازمند سیاست جداگانه", total.excludedOutside] ] as const;
  return <div className="space-y-4" aria-label="نتیجه پیش‌نمایش کسری">
    <p className="text-xs">زمان محاسبه: {stampFormat.format(new Date(preview.asOf))} — مقادیر براساس هم‌پوشانی زمانی و فقط برای روزهای محاسبه‌شده هستند.</p>
    {preview.periodStatus === "CLOSED" && <p role="status" className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">دوره بسته است. این پیش‌نمایش با داده‌های قابل مشاهده فعلی محاسبه شده و جایگزین نسخه نهایی ثبت‌شده نیست.</p>}
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      <span>محاسبه‌شده: {numberFormat.format(total.calculated)}</span><span>بدون موظفی: {numberFormat.format(total.noObligation)}</span><span>پایان‌نیافته: {numberFormat.format(total.pending)}</span><span>نیازمند بررسی: {numberFormat.format(total.review)}</span>
    </div>
    {total.pending + total.review > 0 && <p role="status" className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">گزارش ناقص است؛ روزهای حل‌نشده و پایان‌نیافته در جمع کسری منظور نشده‌اند.</p>}
    {total.calculated > 0 ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {metrics.map(([label, value]) => <div key={label} className="rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/10"><p className="text-xs">{label}</p><p className="mt-2 text-lg font-semibold"><Duration value={value}/></p></div>)}
    </div> : <p className="text-sm">هیچ روز دارای موظفی و نتیجه قابل محاسبه برای جمع‌بندی وجود ندارد.</p>}
    <p className="text-xs">واحد نمایش: ساعت:دقیقه:ثانیه (در صورت نیاز، میلی‌ثانیه). جبران فقط از حضور معتبر خارج از شیفت همان تاریخ کاری، در روزهای عادی همین دوره محاسبه می‌شود. جمعه، تعطیل، روز استراحت و ساعات خارج دوره فعلاً مشمول جبران نیستند. اضافه‌کاری مازاد صرفاً قابل بررسی است، نه تأییدشده؛ جمع کسری باقی‌مانده موقت است. حضور بدون شیفت در گزارش تعیین تکلیف جداگانه بررسی می‌شود.</p>
    <div className="overflow-x-auto"><table className="w-full min-w-[1550px] text-right text-xs">
      <caption className="sr-only">جزئیات روزانه کسری محاسباتی</caption>
      <thead><tr className="border-b border-slate-300 group-data-[theme=dark]/theme:border-white/15">{["تاریخ کاری", "وضعیت", "موظفی", "حضور داخل شیفت", "مرخصی پوشش‌دهنده", "تأخیر", "تعجیل", "وقفه", "غیبت", "کسری اولیه", "حضور خارج شیفت", "جبران کسری", "کسری باقی‌مانده (موقت)", "اضافه‌کاری مازاد قابل بررسی", "خارج از دامنه جبران", "کسری اولیه با گرد کردن ماهانه (دقیقه)", "توضیحات"].map(h => <th key={h} scope="col" className="whitespace-nowrap p-2">{h}</th>)}</tr></thead>
      <tbody>{preview.rows.map(row => <tr key={row.workDate} className="border-b border-slate-200 group-data-[theme=dark]/theme:border-white/10">
        <th scope="row" className="whitespace-nowrap p-2 font-medium">{dateFormat.format(new Date(`${row.workDate}T12:00:00Z`))}</th>
        <td className="whitespace-nowrap p-2">{labels[row.status]}</td>
        {(["required", "inShiftPresence", "approvedLeave", "late", "early", "internalGap", "missedSegment", "uncovered", "outsideShiftPresence"] as const).map(key => <td key={key} className="p-2">{row.detail ? <Duration value={row.detail.milliseconds[key]}/> : "—"}</td>)}
        {(["compensated", "remainingDeficit", "remainingCandidateOvertime", "excludedOutside"] as const).map(key => <td key={key} className="p-2">{row.detail ? <Duration value={row.detail.compensation[key]}/> : "—"}</td>)}
        <td className="p-2">{row.detail ? numberFormat.format(row.detail.legacyUncoveredMinutes) : "—"}</td>
        <td className="min-w-40 p-2">{row.reasons.length ? [...new Set(row.reasons)].join("؛ ") : row.detail?.roundingOnlyMinutes ? "یک دقیقه اختلاف ناشی از گرد کردن ماهانه" : "—"}</td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}
async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store", signal });
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : "دریافت اطلاعات ناموفق بود.";
    throw new Error(message);
  }
  return body;
}
export function MonthlyDeficitPreview({ periodId, onDecisionSaved, initialEmployee }: { periodId: string; onDecisionSaved?: () => void; initialEmployee?: PreviewEmployee }) {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [directory, setDirectory] = useState<PreviewDirectory | null>(null);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [directoryError, setDirectoryError] = useState("");
  const [selected, setSelected] = useState<PreviewEmployee | null>(initialEmployee ?? null);
  const [preview, setPreview] = useState<DeficitPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(Boolean(initialEmployee));
  const [previewError, setPreviewError] = useState("");
  const directoryRequest = useRef<AbortController | null>(null);
  const previewRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    // The parent keys this workspace by period and selected employee. Load the
    // selected table row directly, without a second search or synthetic click.
    if (initialEmployee) {
      const controller = new AbortController(); previewRequest.current = controller;
      const params = new URLSearchParams({ periodId, employeeUserId: initialEmployee.userId });
      void getJson(`/api/attendance/hr/monthly/preview?${params}`, controller.signal)
        .then(raw => parseDeficitPreview(raw, periodId, initialEmployee.userId))
        .then(result => { if (!controller.signal.aborted) setPreview(result); })
        .catch(error => { if (!controller.signal.aborted) setPreviewError(error instanceof Error ? error.message : "خطای پیش‌نمایش"); })
        .finally(() => { if (!controller.signal.aborted) setPreviewBusy(false); });
    }
    return () => { directoryRequest.current?.abort(); previewRequest.current?.abort(); };
  }, [initialEmployee, periodId]);
  async function searchEmployees(search: string, page: number) {
    directoryRequest.current?.abort();
    const controller = new AbortController(); directoryRequest.current = controller;
    setDirectoryBusy(true); setDirectoryError(""); setDirectory(null); setSubmittedQuery(search);
    try {
      const params = new URLSearchParams({ search, page: String(page) });
      const result = parsePreviewDirectory(await getJson(`/api/attendance/hr/monthly/preview/employees?${params}`, controller.signal), page);
      if (!controller.signal.aborted) setDirectory(result);
    } catch (error) { if (!controller.signal.aborted) setDirectoryError(error instanceof Error ? error.message : "خطای دریافت کارکنان"); }
    finally { if (!controller.signal.aborted) setDirectoryBusy(false); }
  }
  function search(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void searchEmployees(query.trim(), 1); }
  async function loadPreview(employee: PreviewEmployee) {
    previewRequest.current?.abort();
    const controller = new AbortController(); previewRequest.current = controller;
    setSelected(employee); setPreview(null); setPreviewError(""); setPreviewBusy(true);
    try {
      const params = new URLSearchParams({ periodId, employeeUserId: employee.userId });
      const result = parseDeficitPreview(await getJson(`/api/attendance/hr/monthly/preview?${params}`, controller.signal), periodId, employee.userId);
      if (!controller.signal.aborted) setPreview(result);
    } catch (error) { if (!controller.signal.aborted) setPreviewError(error instanceof Error ? error.message : "خطای پیش‌نمایش"); }
    finally { if (!controller.signal.aborted) setPreviewBusy(false); }
  }
  return <section className="space-y-4 rounded-2xl border border-slate-200 p-4 group-data-[theme=dark]/theme:border-white/10" aria-label="تقویم و جزئیات کارکرد کارکنان">
    <header><h2 className="font-semibold">تقویم و جزئیات کارکرد کارکنان</h2><p className="mt-1 text-sm">بررسی زنده یک کارمند، حتی بدون خلاصه ذخیره‌شده. این گزارش صرفاً خواندنی است و به معنی تأیید کسری یا کسر حقوق نیست.</p></header>
    <form onSubmit={search} className="flex flex-wrap items-end gap-2">
      <label className="grid flex-1 gap-1 text-sm">نام یا کد پرسنلی<input value={query} onChange={e => setQuery(e.target.value)} maxLength={100} className="min-w-40 rounded-xl border border-slate-300 bg-transparent p-2 group-data-[theme=dark]/theme:border-white/20" placeholder="برای همه کارکنان خالی بگذارید"/></label>
      <button type="submit" disabled={directoryBusy} className={actionStyle}>جست‌وجوی کارکنان</button>
    </form>
    {directoryBusy && <p role="status">در حال دریافت کارکنان...</p>}
    {directoryError && <p role="alert" className="text-red-600">{directoryError}</p>}
    {directory && <div className="space-y-2">
      <p className="text-xs">{numberFormat.format(directory.pagination.total)} نتیجه — کارکنان سابق نیز برای بررسی دوره‌های تاریخی در دسترس‌اند.</p>
      {!directory.rows.length && <p className="text-sm">در این صفحه کارمندی یافت نشد.</p>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{directory.rows.map(employee => <button type="button" key={employee.userId} onClick={() => void loadPreview(employee)} aria-pressed={selected?.userId === employee.userId} className={`${actionStyle} text-right ${selected?.userId === employee.userId ? "border-sky-500" : ""}`}><span className="block">{employee.fullName}</span><span className="block text-xs">{employee.personnelCode ?? "بدون کد"} — {employee.employmentStatus === "FORMER" ? "سابق" : employee.employmentStatus === "ACTIVE" ? "فعال" : employee.employmentStatus}</span></button>)}</div>
      <div className="flex items-center gap-2"><button type="button" disabled={directory.pagination.page <= 1} className={actionStyle} onClick={() => void searchEmployees(submittedQuery, directory.pagination.page - 1)}>قبلی</button><span className="text-xs">صفحه {numberFormat.format(directory.pagination.page)} از {numberFormat.format(directory.pagination.pages)}</span><button type="button" disabled={directory.pagination.page >= directory.pagination.pages || directory.pagination.page >= 9999} className={actionStyle} onClick={() => void searchEmployees(submittedQuery, directory.pagination.page + 1)}>بعدی</button></div>
    </div>}
    {selected && <div className="space-y-3 border-t border-slate-200 pt-4 group-data-[theme=dark]/theme:border-white/10"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{selected.fullName} — {selected.personnelCode ?? "بدون کد"}</h3><button type="button" disabled={previewBusy} onClick={() => void loadPreview(selected)} className={actionStyle}>محاسبه مجدد پیش‌نمایش</button></div>
      {previewBusy && <p role="status">در حال محاسبه پیش‌نمایش...</p>}{previewError && <p role="alert" className="text-red-600">{previewError}</p>}{preview && <>{preview.calendar ? <WorktimeCalendarGrid key={`${periodId}:${selected.userId}`} calendar={preview.calendar} details={preview.rows}/> : <p role="alert" className="text-sm text-amber-600">تقویم این دوره در دسترس نیست؛ جزئیات جدولی را بررسی کنید.</p>}<UnifiedWorkResult preview={preview} employee={selected} periodId={periodId}/><details open={!preview.calendar}><summary className="cursor-pointer text-sm font-medium">جمع‌بندی کسری و جدول تکمیلی</summary><DeficitPreviewResult preview={preview}/></details>{preview.specialOptions&&<SpecialOvertimePanel key={`${periodId}:${selected.userId}`} periodId={periodId} employeeUserId={selected.userId} options={preview.specialOptions} onSaved={()=>{void loadPreview(selected);onDecisionSaved?.();}}/>}<ScheduledOvertimePanel key={`${periodId}:${selected.userId}`} periodId={periodId} employeeUserId={selected.userId} preview={preview} onDecisionSaved={onDecisionSaved}/></>}
    </div>}
  </section>;
}
