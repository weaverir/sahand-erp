"use client";
import {useEffect,useState} from "react";
import {currentJalaliMonth} from "@/modules/attendance/jalali-monthly-period";
import {parseWorktimeCalendar,type WorktimeCalendar} from "@/modules/attendance/worktime-calendar-view";
import {WorktimeCalendarGrid} from "./worktime-calendar";
import {exactDurationLabel} from "@/modules/attendance/deficit-preview-view";
const names=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
type Totals={presence:number;required:number;remainingDeficit:number;approvedOrdinaryOvertime:number;partial:boolean};
type Result={calendar:WorktimeCalendar;totals:Totals|null};
export function PersonalWorktimeCalendar({refreshKey=0}:{refreshKey?:number}){
  const [month,setMonth]=useState(()=>currentJalaliMonth());
  const [result,setResult]=useState<Result|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(true);
  const [refresh,setRefresh]=useState(0);
  const requestKey=`${month.year}:${month.month}:${refresh}:${refreshKey}`;
  const [settledKey,setSettledKey]=useState("");
  useEffect(()=>{const controller=new AbortController();
    async function load(){try{
      const response=await fetch(`/api/attendance/me/calendar?year=${month.year}&month=${month.month}`,{signal:controller.signal,cache:"no-store"});
      const data=await response.json();if(!response.ok)throw Error(typeof data.error==="string"?data.error:"خطای دریافت تقویم");
      if(data.year!==month.year||data.month!==month.month||data.previewOnly!==true)throw Error("پاسخ تقویم نامعتبر است.");
      const calendar=parseWorktimeCalendar(data.calendar);const totals=data.totals;
      if(totals!==null&&(!totals||typeof totals.partial!=="boolean"||![totals.presence,totals.required,totals.remainingDeficit,totals.approvedOrdinaryOvertime].every(v=>Number.isSafeInteger(v)&&v>=0)))throw Error("جمع کارکرد معتبر نیست.");
      if(!controller.signal.aborted){setResult({calendar,totals});setError("");}
    }catch(e){if(!controller.signal.aborted){setResult(null);setError(e instanceof Error?e.message:"خطای تقویم");}}finally{if(!controller.signal.aborted){setSettledKey(requestKey);setBusy(false);}}}
    void load();return()=>controller.abort();
  },[month,requestKey]);
  function move(delta:number){setResult(null);setBusy(true);setError("");setMonth(m=>m.month+delta===0?{year:m.year-1,month:12}:m.month+delta===13?{year:m.year+1,month:1}:{year:m.year,month:m.month+delta});}
  const current=currentJalaliMonth();const button="rounded-lg border border-slate-400/40 px-3 py-2 text-sm disabled:opacity-40";
  return <section className="space-y-4 rounded-2xl border border-slate-400/30 bg-slate-500/5 p-4" aria-label="کارکرد ماهانه من">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">کارکرد ماهانه من</h2><div className="flex items-center gap-2"><button type="button" className={button} disabled={month.year===1402&&month.month===1} onClick={()=>move(-1)}>ماه قبل</button><span>{names[month.month-1]} {month.year.toLocaleString("fa-IR",{useGrouping:false})}</span><button type="button" className={button} disabled={month.year===current.year&&month.month===current.month} onClick={()=>move(1)}>ماه بعد</button><button type="button" className={button} onClick={()=>{setResult(null);setBusy(true);setError("");setRefresh(n=>n+1);}}>تازه‌سازی</button></div></header>
    {(busy||settledKey!==requestKey)&&<p role="status">در حال دریافت کارکرد…</p>}{settledKey===requestKey&&error&&<p role="alert" className="text-amber-400">{error}</p>}
    {settledKey===requestKey&&result&&<>{result.totals?<><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["جمع حضور ماهانه",result.totals.presence],["جمع موظفی محاسبه‌شده",result.totals.required],["کسری باقی‌مانده",result.totals.remainingDeficit],["اضافه‌کاری عادی دارای تصمیم معتبر",result.totals.approvedOrdinaryOvertime]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-400/25 p-3"><p className="text-xs opacity-80">{label}</p><p dir="ltr" className="mt-1 text-lg font-semibold tabular-nums">{exactDurationLabel(Number(value))}</p></div>)}</div><p className="text-xs opacity-80">{result.totals.partial?"جمع موقت شواهد قابل محاسبه؛ گزارش هنوز کامل نیست.":"جمع محاسباتی؛ مبنای قطعی حقوق نیست."}</p></>:<p className="text-sm">جمع کارکرد معتبر این ماه در دسترس نیست؛ ساعت‌های تردد به‌صورت مستقل نمایش داده می‌شوند.</p>}<WorktimeCalendarGrid calendar={result.calendar}/></>}
  </section>;
}
