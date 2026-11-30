"use client";
import { useEffect, useRef, useState } from "react";
import { exactDurationLabel } from "@/modules/attendance/deficit-preview-view";
import { parseReviewBatchPage, parseReviewBatchReceipt, parsePeriodReviewReadiness, type PeriodReviewReadiness, type ReviewBatchPage, type ReviewBatchInput } from "@/modules/attendance/monthly-review-batch-contract";
const buttonStyle="rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium hover:border-sky-500 disabled:opacity-50 group-data-[theme=dark]/theme:border-white/20";
const fmt=new Intl.NumberFormat("fa-IR");
const labels={READY:"آماده ثبت",SAVED:"نسخه جاری ثبت شده",STALE:"نسخه قبلی نامنطبق",BLOCKED:"نیازمند بررسی",SELF_REVIEW:"نیازمند مدیر دیگر"};
export function MonthlyReviewBatch({periodId,revision}:{periodId:string;revision:number}){
  const [data,setData]=useState<ReviewBatchPage|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[selected,setSelected]=useState<string[]>([]);
  const [readiness,setReadiness]=useState<PeriodReviewReadiness|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const endpoint="/api/attendance/hr/monthly/review-batch";
  async function load(page:number,signal:AbortSignal){
    const response=await fetch(`${endpoint}?${new URLSearchParams({periodId,page:String(page)})}`,{cache:"no-store",signal});
    const raw=await response.json();
    if(!response.ok)throw Error(typeof raw?.error==="string"?raw.error:"دریافت وضعیت ناموفق بود.");
    return parseReviewBatchPage(raw,periodId,revision,page);
  }
  async function run(page:number,input?:ReviewBatchInput){
    if(pending.current)return;
    const c=new AbortController();pending.current=c;setBusy(true);setMessage("");setData(null);setSelected([]);setReadiness(null);
    let saved=false;
    try{
      if(input){
        const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(input),signal:c.signal});
        const raw=await response.json();if(!response.ok)throw Error(typeof raw?.error==="string"?raw.error:"ثبت ناموفق بود.");
        parseReviewBatchReceipt(raw,input);saved=true;
      }
      const next=await load(page,c.signal);
      if(!c.signal.aborted){setData(next);if(saved)setMessage(`${fmt.format(input!.entries.length)} نسخه بازبینی معتبر ثبت یا بازیابی شد.`);}
    }catch(e){if(!c.signal.aborted)setMessage((saved?"ثبت موفق بود؛ دریافت فهرست جدید ناموفق است. ":"")+(e instanceof Error?e.message:"عملیات ناموفق بود."));}
    finally{if(pending.current===c)pending.current=null;if(!c.signal.aborted)setBusy(false);}
  }
  async function checkPeriod(){
    if(pending.current)return;
    const c=new AbortController();pending.current=c;setBusy(true);setReadiness(null);setMessage("");
    try{
      const response=await fetch(`${endpoint}?${new URLSearchParams({periodId,mode:"readiness"})}`,{cache:"no-store",signal:c.signal});
      const raw=await response.json();if(!response.ok)throw Error(typeof raw?.error==="string"?raw.error:"بررسی کل دوره ناموفق بود.");
      const result=parsePeriodReviewReadiness(raw,periodId,revision);
      if(!c.signal.aborted)setReadiness(result);
    }catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:"بررسی ناموفق بود.");}
    finally{if(pending.current===c)pending.current=null;if(!c.signal.aborted)setBusy(false);}
  }
  const eligible=data?.rows.filter(r=>r.state==="READY"||r.state==="STALE")??[];
  function save(){
    if(!data||!selected.length||pending.current)return;
    const entries=eligible.filter(r=>selected.includes(r.employeeUserId)&&r.evidenceKey).map(r=>({employeeUserId:r.employeeUserId,evidenceKey:r.evidenceKey!}));
    if(entries.length!==selected.length)return;
    if(!window.confirm(`نسخه بازبینی ${fmt.format(entries.length)} کارمند منتخب ثبت شود؟ این عملیات قفل ماه یا تأیید حقوق نیست.`))return;
    void run(data.page,{periodId,revision,entries});
  }
  return <section className="space-y-3 rounded-2xl border border-slate-200 p-4 group-data-[theme=dark]/theme:border-white/10" aria-label="بازبینی گروهی کارکرد">
    <header className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="font-semibold">بازبینی گروهی کارکرد ماهانه</h2><p className="mt-1 text-xs">نسخه‌های ثبت‌شده با شواهد فعلی تطبیق داده می‌شوند. ثبت گروهی فقط برای کارکنان منتخبِ آماده، در یک تراکنش انجام می‌شود؛ این نسخه‌ها مبنای پرداخت یا مجوز بستن ماه نیستند.</p></div><button type="button" className={buttonStyle} disabled={busy} onClick={()=>void run(data?.page??1)}>{busy?"در حال بررسی...":"بررسی و تازه‌سازی"}</button></header>
    <button type="button" className={buttonStyle} disabled={busy} onClick={()=>void checkPeriod()}>بررسی آمادگی کل دوره</button>
    {readiness&&<div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm group-data-[theme=dark]/theme:border-white/10"><p className="font-medium">{readiness.allCurrent?"تمام نسخه‌های بازبینی مشمولان در زمان بررسی منطبق بودند.":"نسخه بازبینی همه کارکنان هنوز منطبق نیست."}</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-3"><span>کل مشمولان: {fmt.format(readiness.total)}</span>{Object.entries(readiness.counts).map(([k,v])=><span key={k}>{labels[k as keyof typeof labels]}: {fmt.format(v)}</span>)}</div><p className="text-xs">نتیجه فقط مربوط به زمان بررسی است؛ مجوز قفل ماه یا پرداخت نیست.</p></div>}
    {message&&<p role="status" className="text-sm">{message}</p>}
    {data&&<><div className="flex flex-wrap items-center gap-3 text-sm"><span>کل کارکنان مشمول دوره: {fmt.format(data.total)}</span><span>صفحه: {fmt.format(data.page)} از {fmt.format(Math.max(1,Math.ceil(data.total/data.pageSize)))}</span><span>آماده ثبت در این صفحه: {fmt.format(eligible.length)}</span></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={buttonStyle} disabled={busy||!eligible.length} onClick={()=>setSelected(eligible.map(r=>r.employeeUserId))}>انتخاب موارد آماده این صفحه</button><button type="button" className={buttonStyle} disabled={busy||!selected.length} onClick={()=>setSelected([])}>پاک کردن انتخاب</button><button type="button" className={buttonStyle} disabled={busy||!selected.length} onClick={save}>ثبت گروهی ({fmt.format(selected.length)})</button></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[750px] text-right text-xs"><thead><tr>{["انتخاب","کارمند","وضعیت نسخه","موظفی","جبران کسری","کسری نهایی","اضافه‌کاری تأییدشده","علت یا توضیح"].map(x=><th key={x} scope="col" className="p-2">{x}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={r.employeeUserId} className="border-t border-slate-200 group-data-[theme=dark]/theme:border-white/10"><td className="p-2"><input type="checkbox" aria-label={`انتخاب ${r.fullName}`} disabled={busy||!(r.state==="READY"||r.state==="STALE")} checked={selected.includes(r.employeeUserId)} onChange={e=>{const checked=e.target.checked;setSelected(old=>checked?[...new Set([...old,r.employeeUserId])]:old.filter(id=>id!==r.employeeUserId));}}/></td><th scope="row" className="p-2">{r.fullName}<span className="block text-xs font-normal">{r.personnelCode??"—"}</span></th><td className="p-2">{labels[r.state]}</td>{[r.metrics?.required,r.metrics?.compensated,r.metrics?.remainingDeficit,r.metrics?.approvedOvertime].map((v,i)=><td key={i} className="p-2" dir="ltr">{v===undefined?"—":exactDurationLabel(v)}</td>)}<td className="p-2">{r.message??"—"}</td></tr>)}</tbody></table></div>
      {!data.rows.length&&<p className="text-sm">در این صفحه کارمندی وجود ندارد.</p>}
      <div className="flex gap-2"><button type="button" className={buttonStyle} disabled={busy||data.page<=1} onClick={()=>void run(data.page-1)}>صفحه قبل</button><button type="button" className={buttonStyle} disabled={busy||data.page*data.pageSize>=data.total} onClick={()=>void run(data.page+1)}>صفحه بعد</button></div>
    </>}
  </section>;
}
