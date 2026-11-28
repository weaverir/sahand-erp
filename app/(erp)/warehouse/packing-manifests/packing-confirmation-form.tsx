'use client';
import { useState,type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import type { ConfirmationCommand } from '@/modules/warehouse/packing-confirmation-policy';
type PackageLabel={id:string;code:string;sequence:number;sku:string;batchNumber:string;quantity:string};
export function PackingLabel({order,p}:{order:string;p:PackageLabel}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function printLabel(){
  if(busy)return;setError('');const w=window.open('','_blank','width=420,height=560');if(!w){setError('مرورگر پنجره چاپ را مسدود کرده است.');return;}
  w.opener=null;setBusy(true);
  try{const src=await QRCode.toDataURL(p.code,{width:260,margin:4,errorCorrectionLevel:'M'});if(w.closed)throw Error('پنجره چاپ بسته شد.');const d=w.document;d.title='Packing label';d.body.replaceChildren();d.body.style.cssText='font:14px sans-serif;text-align:center;margin:12px;color:black;background:white';
   const h=d.createElement('h2');h.textContent='بسته '+p.sequence;d.body.append(h);
   for(const text of [order,p.sku,p.batchNumber,'تعداد: '+p.quantity,p.code]){const line=d.createElement('p');line.textContent=text;d.body.append(line);}
   const img=d.createElement('img');img.width=260;img.height=260;img.alt=p.code;img.onload=()=>{if(!w.closed){w.focus();w.print();}};img.onerror=()=>{if(!w.closed)w.close();setError('تصویر QR قابل چاپ نیست.');};d.body.append(img);img.src=src;
  }catch(e){if(!w.closed)w.close();setError(e instanceof Error?e.message:'چاپ ناموفق بود.');}finally{setBusy(false);}
 }
 return <div className="space-y-1"><button type="button" disabled={busy} onClick={printLabel} className="rounded border px-2 py-1 text-sm">{busy?'آماده‌سازی…':'چاپ QR'}</button>{error&&<p role="alert" className="text-xs">{error}</p>}</div>;
}
export default function PackingConfirmationForm({order,manifestId,packages}:{order:string;manifestId:string;packages:PackageLabel[]}){
 const router=useRouter(),[observed,setObserved]=useState(()=>packages.map(()=>({code:'',quantity:''}))),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 function update(i:number,key:'code'|'quantity',value:string){setObserved(prev=>prev.map((p,j)=>i===j?{...p,[key]:value}:p));}
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;setBusy(true);setError('');try{
  const command:ConfirmationCommand={order,manifestId,observed,note};const body=JSON.stringify(command);if(new TextEncoder().encode(body).length>8192)throw Error('حجم درخواست زیاد است.');
  const r=await fetch('/api/warehouse/packing-confirmation',{method:'POST',headers:{'Content-Type':'application/json'},body,cache:'no-store'}),v=await r.json();if(!r.ok||!v.success)throw Error(v.error??'تأیید ناموفق بود.');router.refresh();
 }catch(e){setError(e instanceof Error?e.message:'تأیید ناموفق بود.');}finally{setBusy(false);}}
 return <form onSubmit={submit} className="space-y-3 rounded-xl border p-3"><h4 className="font-bold">تأیید مستقل شمارش فیزیکی</h4><p className="text-sm">شناسه هر بسته را با اسکنر متصل به دستگاه یا ورود دستی ثبت و تعداد واقعی را شمارش کنید. تأیید تمام بسته‌ها یکجا انجام می‌شود. مغایرت مانع تأیید است. بعد از تأیید، لغو عادی سند مسدود خواهد شد.</p>
 {packages.map((p,i)=><div key={p.id} className="grid gap-2 rounded border p-2 sm:grid-cols-2"><label>شناسه خوانده‌شده بسته {p.sequence}<input className="block w-full rounded border bg-transparent p-2" dir="ltr" required maxLength={133} value={observed[i].code} disabled={busy} onChange={e=>update(i,'code',e.target.value.trim())} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();const next=e.currentTarget.closest('div')?.querySelectorAll('input')[1];next?.focus();}}}/></label><label>تعداد واقعی<input className="block w-full rounded border bg-transparent p-2" dir="ltr" inputMode="numeric" required pattern="[1-9][0-9]{0,13}" maxLength={14} value={observed[i].quantity} disabled={busy} onChange={e=>update(i,'quantity',e.target.value)}/></label></div>)}
 <label className="block">شرح تأیید<input className="block w-full rounded border bg-transparent p-2" required minLength={3} maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>{error&&<p role="alert">{error}</p>}<button type="submit" disabled={busy} className="rounded border px-4 py-2">{busy?'در حال بررسی…':'تأیید فیزیکی تمام بسته‌ها'}</button></form>;
}
