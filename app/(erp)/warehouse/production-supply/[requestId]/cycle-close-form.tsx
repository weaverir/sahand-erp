'use client';
import { useRef,useState,type FormEvent } from 'react';
export default function CycleCloseForm({supplyId,requestId}:{supplyId:string;requestId:string}){
  const [note,setNote]=useState(''),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[error,setError]=useState('');
  const pending=useRef(false);
  async function submit(e:FormEvent){
    e.preventDefault();if(pending.current||locked||note.trim().length<3)return;
    if(!window.confirm('چرخه خرید قبلی خاتمه یابد؟ این تصمیم تأیید تاریخی را حذف نمی‌کند و خرید بعدی نیازمند ثبت و تأیید مستقل است.'))return;
    pending.current=true;setBusy(true);setError('');
    try{const response=await fetch('/api/warehouse/production-supply-cycle-close',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({supplyId,requestId,note})});const body=await response.json() as {data?:{closedAt:string};message?:string;error?:string};if(!response.ok||!body.data?.closedAt)throw new Error(body.message||body.error||'خاتمه ناموفق بود.');setLocked(true);window.location.reload();}catch(e){setError(e instanceof Error?e.message:'نتیجه مشخص نیست؛ صفحه را دوباره باز کنید.');setLocked(true);}finally{pending.current=false;setBusy(false);}
  }
  return <form onSubmit={submit} className="space-y-3 rounded-lg border border-amber-500/30 p-3"><h3 className="font-semibold text-sm">خاتمه مستند چرخه خرید قبلی</h3><p className="text-xs leading-6 opacity-80">فقط درخواست تأییدشده بدون سفارش، سفارش رد یا لغوشده، یا سفارش با دریافت کامل قابل خاتمه است. تأمین مواد تنها با رزرو و حواله معتبر کامل می‌شود.</p><label className="block text-sm">دلیل خاتمه<textarea value={note} onChange={e=>setNote(e.target.value)} required minLength={3} maxLength={1000} rows={3} disabled={busy||locked} className="mt-1 block w-full rounded-lg border border-slate-400/40 bg-transparent px-3 py-2"/></label><button disabled={busy||locked||note.trim().length<3} className="min-h-11 w-full rounded-lg border border-amber-500/50 px-3 py-2 text-sm font-semibold disabled:opacity-50">{busy?'در حال بررسی...':'بررسی و خاتمه چرخه'}</button>{error&&<p role="alert" className="text-sm text-red-600 dark:text-red-400">{error} برای تلاش مجدد صفحه را تازه کنید.</p>}</form>;
}
