"use client";
import {useState} from "react";
import type {WorktimeCalendar} from "@/modules/attendance/worktime-calendar-view";
import type {PreviewRow} from "@/modules/attendance/deficit-preview-view";
import {exactDurationLabel} from "@/modules/attendance/deficit-preview-view";
const persianDay=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"UTC",day:"numeric"});
const fullDate=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"UTC",dateStyle:"full"});
const clock=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
export function WorktimeCalendarGrid({calendar,details}:{calendar:WorktimeCalendar;details?:readonly PreviewRow[]}){
  const [selected,setSelected]=useState<string|null>(null);
  const offset=(new Date(`${calendar.days[0].date}T00:00:00Z`).getUTCDay()+1)%7;
  const row=details?.find(r=>r.workDate===selected);
  const statusLabel={CALCULATED:"محاسبه‌شده",NO_OBLIGATION:"بدون موظفی",REVIEW_REQUIRED:"نیازمند بررسی",NOT_ELAPSED:"پایان‌نیافته"};
  return <section dir="rtl" className="space-y-3" aria-label="تقویم کارکرد ماهانه">
    <div className="overflow-x-auto"><div className="grid min-w-[490px] grid-cols-7 gap-1.5">
      {["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(d=><div key={d} className="p-1 text-center text-xs font-medium opacity-70">{d}</div>)}
      {Array.from({length:offset},(_,i)=><div key={`blank-${i}`} aria-hidden="true"/>)}
      {calendar.days.map(d=>{const status=details?.find(r=>r.workDate===d.date)?.status;const inside=<><span className="font-semibold">{persianDay.format(new Date(`${d.date}T00:00:00Z`))}</span>{status&&<span className="mt-1 block text-[10px] opacity-80">{statusLabel[status]}</span>}<div className="mt-1 space-y-1 text-[11px] tabular-nums"><p className="text-emerald-600 group-data-[theme=dark]/theme:text-emerald-300">ورود {d.entries.length?d.entries.map(t=>clock.format(new Date(t))).join("، "):"—"}</p><p className="text-sky-600 group-data-[theme=dark]/theme:text-sky-300">خروج {d.exits.length?d.exits.map(t=>clock.format(new Date(t))).join("، "):"—"}</p></div></>;
        const style=`min-h-24 rounded-xl border p-2 text-right border-slate-200 group-data-[theme=dark]/theme:border-white/15 ${status==="REVIEW_REQUIRED"?"border-amber-500 bg-amber-500/10":status==="NOT_ELAPSED"?"opacity-60":selected===d.date&&details?"border-sky-500 bg-sky-500/10":""}`;
        return details?<button key={d.date} type="button" aria-label={fullDate.format(new Date(`${d.date}T00:00:00Z`))} aria-pressed={selected===d.date} onClick={()=>setSelected(d.date)} className={style}>{inside}</button>:<div key={d.date} className={style}>{inside}</div>;
      })}
    </div></div>
    {details&&!row&&<p className="text-sm opacity-80">برای مشاهده جزئیات محاسبات، یکی از روزهای تقویم را انتخاب کنید.</p>}
    {details&&row&&<div className="rounded-xl border border-slate-200 p-3 group-data-[theme=dark]/theme:border-white/15"><h4 className="font-medium">جزئیات تاریخ کاری: {fullDate.format(new Date(`${row.workDate}T00:00:00Z`))}</h4>{row.detail?<div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{[["موظفی",row.detail.milliseconds.required],["حضور داخل شیفت",row.detail.milliseconds.inShiftPresence],["مرخصی پوشش‌دهنده",row.detail.milliseconds.approvedLeave],["تأخیر",row.detail.milliseconds.late],["تعجیل",row.detail.milliseconds.early],["وقفه میان شیفت",row.detail.milliseconds.internalGap],["غیبت بخش کامل شیفت",row.detail.milliseconds.missedSegment],["حضور خارج شیفت",row.detail.milliseconds.outsideShiftPresence],["کسری اولیه",row.detail.milliseconds.uncovered],["جبران کسری",row.detail.compensation.compensated],["کسری نهایی موقت",row.detail.compensation.remainingDeficit],["مازاد قابل بررسی",row.detail.compensation.remainingCandidateOvertime],["خارج از دامنه جبران",row.detail.compensation.excludedOutside]].map(([label,value])=><div key={label} className="rounded-lg bg-slate-500/10 p-2 text-sm"><p>{label}</p><p dir="ltr" className="font-semibold tabular-nums">{exactDurationLabel(Number(value))}</p></div>)}</div>:<p className="mt-2 text-sm">{row.reasons.join("؛ ")||"زمان محاسبه این روز هنوز نرسیده است."}</p>}</div>}
    <p className="text-xs opacity-70">ورود و خروج بر اساس تاریخ واقعی تهران نمایش داده می‌شوند؛ خروج شیفت شب ممکن است در روز بعد باشد. — یعنی تردد ثبت‌شده قابل نمایش نیست.</p>
  </section>;
}
