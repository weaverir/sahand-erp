"use client";
import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {FORECAST_LABELS,dayDifference} from '@/modules/warehouse/supply-forecast-policy';
type Props={requestId:string;revision:string|null;initialEta:string|null;canEdit:boolean;state:keyof typeof FORECAST_LABELS;hasShortage:boolean;lastNote:string|null;requiredBy:string;today:string};
export default function SupplyForecastForm(p:Props){
  const lock=useRef(false);
  const router=useRouter(),[eta,setEta]=useState(p.initialEta??''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const delta=p.initialEta?dayDifference(p.requiredBy,p.initialEta):null;
  const date=(v:string)=>new Intl.DateTimeFormat('fa-IR',{timeZone:'UTC',dateStyle:'long'}).format(new Date(v+'T00:00:00Z'));
  async function submit(){if(lock.current||!p.canEdit||!p.hasShortage||!note.trim())return;lock.current=true;setBusy(true);setMessage('');try{
    const response=await fetch('/api/warehouse/supply-forecast',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({requestId:p.requestId,expectedRevision:p.revision,eta:eta||null,note})});
    const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error??'ثبت ناموفق بود.');
    setNote('');setMessage('تخمین ثبت شد.');router.refresh();
  }catch(e){setMessage(e instanceof Error?e.message:'ثبت ناموفق بود.');}finally{lock.current=false;setBusy(false);}}
  return <section className="space-y-3 rounded-xl border border-slate-400/30 p-4 sm:p-5">
    <h2 className="font-bold">برآورد زمان تأمین مواد اولیه</h2>
    <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-slate-500/10 p-3"><p className="text-xs opacity-70">زمان احتمالی آمادگی برای مصرف</p><p className="mt-1 font-bold">{p.initialEta?date(p.initialEta):'نامشخص'}</p></div><div className="rounded-lg bg-amber-500/10 p-3"><p className="text-xs opacity-70">ارزیابی ریسک</p><p className="mt-1 font-bold">{FORECAST_LABELS[p.state]}</p></div></div>
    {delta!==null&&<p className="text-sm">{delta>0?`${delta.toLocaleString("fa-IR")} روز پس از تاریخ نیاز اولیه`:delta===0?"هم‌زمان با تاریخ نیاز اولیه":`${(-delta).toLocaleString("fa-IR")} روز پیش از تاریخ نیاز اولیه`}؛ اثر احتمالی بر آمادگی ماده، نه بر زمان پایان تولید.</p>}
    {p.lastNote&&<p className="break-words text-sm opacity-80">توضیح آخر: {p.lastNote}</p>}
    <p className="text-xs leading-6 opacity-75">تاریخ اعلامی برای پوشش کسری جاری این درخواست است، نه رسید انبار، رزرو یا موعد قطعی تحویل. برآورد مستقل برای هر درخواست است و موجودی مشترک را تضمین نمی‌کند.</p>
    {p.canEdit&&p.hasShortage&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void submit();}}><label className="block text-sm">تاریخ احتمالی تأمین (میلادی؛ خالی = نامشخص)<input type="date" min={p.today} value={eta} onChange={e=>setEta(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-400/40 bg-transparent p-2"/></label><label className="block text-sm">دلیل یا توضیح تأمین<textarea required maxLength={500} value={note} onChange={e=>setNote(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-400/40 bg-transparent p-2"/></label><button disabled={busy||!note.trim()} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?'در حال ثبت…':'ثبت برآورد مدیرعامل'}</button></form>}
    <p role="status" className="text-sm">{message}</p>
  </section>;
}
