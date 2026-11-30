'use client';
import { useEffect,useRef,useState } from 'react';
import { parseFinalReleaseStatus,parseFinalReleaseReceipt,type FinalReleaseStatus } from '@/modules/attendance/monthly-final-release-contract';
const button='rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium hover:border-sky-500 disabled:opacity-50 group-data-[theme=dark]/theme:border-white/20';
const fmt=new Intl.NumberFormat('fa-IR');
export function MonthlyFinalRelease({periodId,revision}:{periodId:string;revision:number}){
 const [data,setData]=useState<FinalReleaseStatus|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef<AbortController|null>(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 const endpoint='/api/attendance/hr/monthly/final-release';
 async function run(mode:'check'|'save'|'export'){
   if(pending.current)return;
   const input=data?.input,expected=data?.receipt;
   if(mode==='save'&&(!input||!window.confirm('سند نهایی دقیق کارکرد همه مشمولان ثبت شود؟ سند تغییرناپذیر است، اما ماه و پرداخت حقوق قفل نمی‌شوند.')))return;
   if(mode==='export'&&(!expected||data?.state!=='CURRENT'))return;
   const c=new AbortController();pending.current=c;setBusy(true);setData(null);setMessage('');
   try{
     if(mode==='save'){
       const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:c.signal});const raw=await r.json();
       if(!r.ok)throw Error(typeof raw?.error==='string'?raw.error:'ثبت سند ناموفق بود.');
       const result=parseFinalReleaseReceipt(raw,periodId,revision);if(result.evidenceKey!==input?.evidenceKey)throw Error('رسید با شواهد انتخاب‌شده همخوان نیست.');
       if(!c.signal.aborted)setMessage(`نسخه ${fmt.format(result.sequence)} با موفقیت ثبت شد.`);
     }
     if(mode==='export'){
       const r=await fetch(`${endpoint}?${new URLSearchParams({periodId,mode:'export'})}`,{cache:'no-store',signal:c.signal});const raw=await r.json();
       if(!r.ok)throw Error(typeof raw?.error==='string'?raw.error:'دریافت خروجی ناموفق بود.');
       const result=parseFinalReleaseReceipt(raw.receipt,periodId,revision);
       if(!expected||result.releaseId!==expected.releaseId||result.evidenceKey!==expected.evidenceKey||raw.unit!=='milliseconds'||!Array.isArray(raw.worktime)||raw.worktime.length!==result.count)throw Error('خروجی با نسخه بررسی‌شده همخوان نیست.');
       if(c.signal.aborted)return;
       const url=URL.createObjectURL(new Blob([JSON.stringify(raw,null,2)],{type:'application/json'}));
       try{const a=document.createElement('a');a.href=url;a.download=`worktime-${periodId}-${result.sequence}.json`;a.click();}finally{URL.revokeObjectURL(url);}
     }
     const r=await fetch(`${endpoint}?${new URLSearchParams({periodId})}`,{cache:'no-store',signal:c.signal});const raw=await r.json();
     if(!r.ok)throw Error(typeof raw?.error==='string'?raw.error:'بررسی سند ناموفق بود.');
     const next=parseFinalReleaseStatus(raw,periodId,revision);if(!c.signal.aborted)setData(next);
   }catch(e){if(!c.signal.aborted)setMessage(e instanceof Error?e.message:'عملیات ناموفق بود.');}
   finally{if(pending.current===c)pending.current=null;if(!c.signal.aborted)setBusy(false);}
 }
 return <section aria-label="سند نهایی کارکرد" className="space-y-3 rounded-2xl border border-slate-200 p-4 group-data-[theme=dark]/theme:border-white/10">
   <h2 className="font-semibold">سند نهایی کارکرد ماهانه</h2><p className="text-xs leading-6">همه نسخه‌های بازبینی دوباره تطبیق داده می‌شوند و یک سند تغییرناپذیر برای تحویل کارکرد ثبت می‌شود. این سند قفل اطلاعات خام ماه یا تأیید مبلغ حقوق نیست؛ در صورت تغییر شواهد، خروجی جاری نامعتبر می‌شود.</p>
   <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={()=>void run('check')}>{busy?'در حال بررسی...':'بررسی سند نهایی'}</button>{data?.state==='READY'&&<button type="button" className={button} disabled={busy} onClick={()=>void run('save')}>ثبت نسخه نهایی کارکرد</button>}{data?.state==='CURRENT'&&<button type="button" className={button} disabled={busy} onClick={()=>void run('export')}>دریافت خروجی دقیق JSON</button>}</div>
   {data&&<div className="space-y-1 text-sm"><p className="font-medium">{data.state==='CURRENT'?'نسخه نهایی جاری و منطبق':data.state==='READY'?'آماده ثبت نسخه نهایی':data.state==='STALE'?'نسخه قبلی دیگر منطبق نیست':'سند نهایی هنوز قابل ثبت نیست'}</p><p>تعداد مشمولان: {fmt.format(data.count)}</p>{data.receipt&&<p>شماره آخرین نسخه ثبت‌شده: {fmt.format(data.receipt.sequence)} — {new Date(data.receipt.releasedAt).toLocaleString('fa-IR',{timeZone:'Asia/Tehran'})}</p>}{data.message&&<p>{data.message}</p>}</div>}
   {message&&<p role="status" className="text-sm">{message}</p>}
 </section>;
}
