'use client';
import { useRef,useState,type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
type Props={supplyId:string;sku:string;shortage:string;quantityLabel:string;suppliers:{code:string;name:string}[]};
const field='mt-1 block w-full rounded-lg border border-slate-400/40 bg-transparent px-3 py-2 text-sm';
export default function SupplyPurchaseForm({supplyId,sku,shortage,quantityLabel,suppliers}:Props){
  const [supplierCode,setSupplier]=useState(''),[note,setNote]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[locked,setLocked]=useState(false),[submitted,setSubmitted]=useState<string|null>(null);
  const router=useRouter();
  const pending=useRef(false);
  async function submit(e:FormEvent){
    e.preventDefault();if(pending.current||locked||!supplierCode||note.trim().length<3)return;
    if(!window.confirm('درخواست خرید برای تمام کسری جاری ثبت شود؟ تأیید خرید و ثبت رسید انبار جداگانه انجام می‌شوند.'))return;
    pending.current=true;setBusy(true);setError('');
    try{
      const requestId=crypto.randomUUID();setSubmitted(requestId);
      const r=await fetch('/api/warehouse/production-supply-purchases',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({supplyId,requestId,sku,supplierCode,expectedShortage:shortage,note})});
      const body=await r.json() as {data?:{id:string};message?:string;error?:string};
      if(!r.ok||!body.data?.id){setLocked(true);throw new Error(body.message||body.error||'ثبت ناموفق بود؛ صفحه را به‌روز کنید.');}
      setLocked(true);router.push(`/warehouse/purchase-requests?status=ALL&requestId=${encodeURIComponent(body.data.id)}`);
    }catch(e){setLocked(true);setError(e instanceof Error?e.message:'نتیجه ثبت مشخص نیست.');}finally{pending.current=false;setBusy(false);}
  }
  return <form className="space-y-3" onSubmit={submit}><fieldset disabled={busy||locked} className="space-y-3">
    <div className="rounded-lg bg-teal-500/10 p-3"><p className="text-xs opacity-75">مقدار درخواست (تمام کسری جاری)</p><p className="mt-1 font-bold tabular-nums">{quantityLabel}</p></div>
    <label className="block text-sm">تأمین‌کننده پیشنهادی<select required className={field} value={supplierCode} onChange={e=>setSupplier(e.target.value)}><option value="">انتخاب تأمین‌کننده</option>{suppliers.map(s=><option key={s.code} value={s.code}>{s.name} — {s.code}</option>)}</select></label>
    <label className="block text-sm">شرح نیاز<textarea className={field} required minLength={3} maxLength={1000} rows={3} value={note} onChange={e=>setNote(e.target.value)} /></label>
    <button disabled={!supplierCode||note.trim().length<3||busy||locked} className="min-h-11 w-full rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50">{busy?'در حال ثبت...':'ثبت درخواست خرید برای کسری جاری'}</button>
    </fieldset>{error&&<p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}{locked&&<div className="space-y-1 text-xs"><p>برای بررسی مجدد کسری، صفحه را به‌روز کنید.</p>{submitted&&<Link className="underline" href={`/warehouse/purchase-requests?status=ALL&requestId=${encodeURIComponent(submitted)}`}>بررسی نتیجه ثبت با شناسه درخواست</Link>}</div>}</form>;
}
