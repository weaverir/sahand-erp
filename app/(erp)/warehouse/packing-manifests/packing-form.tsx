'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { PackingCommand } from '@/modules/warehouse/packing-manifest-policy';
type Source={lineId:string;batchId:string;locationId:string;label:string;proposed:string};
export default function PackingForm({order,sources,manifestId}:{order:string;sources?:Source[];manifestId?:string}){
 const router=useRouter();const [splits,setSplits]=useState(()=>sources?.map(s=>s.proposed)??[]);const [note,setNote]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(busy)return;setBusy(true);setError('');try{
  const packages=sources?.flatMap((s,i)=>splits[i].split(/[,،]/).map(v=>({lineId:s.lineId,batchId:s.batchId,locationId:s.locationId,quantity:v.trim()})))??[];
  if(!manifestId&&(packages.length<1||packages.length>40||packages.some(p=>! /^[1-9][0-9]{0,13}$/.test(p.quantity))))throw new Error('حداکثر ۴۰ بسته با تعداد صحیح مثبت ثبت کنید.');
  const command:PackingCommand=manifestId?{action:'CANCEL',order,manifestId,note}:{action:'CREATE',order,packages,note};
  const body=JSON.stringify(command);if(new TextEncoder().encode(body).length>8192)throw new Error('حجم سند از سقف مجاز بیشتر است.');
  const response=await fetch('/api/warehouse/packing-manifests',{method:'POST',headers:{'Content-Type':'application/json'},body,cache:'no-store'});const result=await response.json();if(!response.ok||!result.success)throw new Error(result.error??'ثبت ناموفق بود.');router.refresh();
 }catch(e){setError(e instanceof Error?e.message:'عملیات ناموفق بود.');}finally{setBusy(false);}}
 return <form onSubmit={submit} className="space-y-3 rounded-xl border border-slate-400/30 p-3">
  {sources?.map((s,i)=><label key={JSON.stringify([s.lineId,s.batchId,s.locationId])} className="block text-sm">{s.label} — تعداد قابل تخصیص: {s.proposed}<input dir="ltr" className="block w-full rounded-lg border bg-transparent p-2" disabled={busy} required maxLength={600} value={splits[i]} onChange={e=>setSplits(prev=>prev.map((v,j)=>i===j?e.target.value:v))}/></label>)}
  <label className="block text-sm">{manifestId?'دلیل لغو پیش‌نویس':'شرح ثبت پیش‌نویس'}<input className="block w-full rounded-lg border bg-transparent p-2" required minLength={3} maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
  {error&&<p role="alert">{error}</p>}<button disabled={busy} className="rounded-lg border px-4 py-2" type="submit">{busy?'در حال ثبت…':manifestId?'لغو پیش‌نویس و آزادسازی رزرو تکمیلی':'ثبت پیش‌نویس بسته‌ها و رزرو تکمیلی'}</button>
 </form>;
}
