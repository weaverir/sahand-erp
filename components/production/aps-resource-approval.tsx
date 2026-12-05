'use client';
import { useState } from 'react';
import type { ResourceSettings } from '@/modules/production/aps-resource-approval-policy';
export default function ApsResourceApproval({token,settings,count}:{token:string;settings:ResourceSettings;count:number}){
  const [confirmed,setConfirmed]=useState(false),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[message,setMessage]=useState('');
  async function submit(){
    if(busy||done||!confirmed||!note.trim())return;
    setBusy(true);setMessage('');
    try{const response=await fetch('/api/production/aps-resource-approval',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...settings,token,confirm:true,note})});const body=await response.json();if(!response.ok||body.success!==true)throw new Error(typeof body.error==='string'?body.error:'ثبت ناموفق بود.');setDone(true);setMessage('تخصیص‌ها ثبت شدند. برای مشاهده برنامه جدید، صفحه را دوباره محاسبه کنید.');}
    catch(e){setMessage(e instanceof Error?e.message:'نتیجه ثبت مشخص نیست؛ پیش از تکرار، تخصیص‌ها را بررسی کنید.');}finally{setBusy(false);}
  }
  return <section className="rounded-xl border border-slate-400/30 p-4 space-y-3"><h2 className="font-bold">ثبت گروهی پیشنهادهای استفاده‌شده ({count.toLocaleString('fa-IR')})</h2><p className="text-sm opacity-80">با این اقدام، تخصیص واقعی کل جلسه ثبت می‌شود، اما برنامه APS تصویب نمی‌شود. همه پیشنهادهای استفاده‌شده با هم ثبت می‌شوند یا هیچ‌کدام ثبت نمی‌شود.</p><label className="block text-sm">شرح تصمیم<textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={500} disabled={busy||done} className="block w-full rounded-lg border border-slate-400/40 bg-transparent p-2 mt-1"/></label><label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||done}/>تمام ردیف‌های استفاده‌شده و اثر آن‌ها بر سفارش‌ها را بررسی کردم.</label><button type="button" disabled={busy||done||!confirmed||!note.trim()} onClick={submit} className="rounded-lg bg-blue-700 text-white px-4 py-2 disabled:opacity-40">{busy?'در حال ثبت…':'ثبت تخصیص‌ها'}</button>{message&&<p role="status" className="text-sm">{message}</p>}{done&&<button type="button" className="underline" onClick={()=>window.location.reload()}>محاسبه دوباره</button>}</section>;
}
