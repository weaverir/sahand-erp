"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ScanLine } from "lucide-react";

type Kit={id:string;qrCode:string;status:string;targetFinishedPieces:number;sequence:number;workOrder:{orderNumber:string};sourceLocation:{name:string;warehouse:{name:string}};receiver:{fullName:string};lines:{id:string;item:{name:string;baseUnit:string};batch:{batchNumber:string};quantity:string}[]};
export default function MaterialKitScanClient({code}:{code:string}){
  const [kit,setKit]=useState<Kit|null>(null);const [error,setError]=useState("");const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);
  const load=useCallback(async()=>{
    setError("");setKit(null);
    try{const r=await fetch(`/api/warehouse/material-kits/scan?code=${encodeURIComponent(code)}`,{cache:"no-store",credentials:"same-origin"});const json=await r.json() as {success:boolean;data:Kit;error?:string};if(!r.ok||!json.success)throw new Error(json.error??"QR قابل بازیابی نیست.");setKit(json.data);}
    catch(e){setError(e instanceof Error?e.message:"شناسه بسته معتبر نیست.");}
  },[code]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);
  async function accept(){if(!kit)return;setBusy(true);setError("");try{
    const r=await fetch(`/api/warehouse/material-kits/${kit.id}/accept`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({qrCode:code})});const j=await r.json() as {success:boolean;error?:string};if(!r.ok||!j.success)throw new Error(j.error??"ثبت دریافت ناموفق بود.");setDone(true);await load();
  }catch(e){setError(e instanceof Error?e.message:"ثبت دریافت ناموفق بود.");}finally{setBusy(false);}}
  return <main dir="rtl" className="mx-auto max-w-2xl space-y-5 py-8">
    <Link href="/warehouse" className="inline-flex items-center gap-1 text-xs text-blue-600"><ArrowRight size={14}/> بازگشت</Link>
    <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 group-data-[theme=dark]/theme:bg-[#151b37] group-data-[theme=dark]/theme:border-white/10">
      <h1 className="flex items-center gap-2 text-xl font-bold"><ScanLine size={22}/> تأیید دریافت کیت تولید</h1>
      <p className="mt-2 text-sm text-slate-500">QR فقط شماره بسته را مشخص می‌کند. تأیید با حساب کاربری مسئول شیفت تعیین‌شده انجام می‌شود.</p>
      <Link href={`/production/stations/scan?code=${encodeURIComponent(code)}`} className="mt-4 block rounded-xl border p-3 text-center text-sm font-bold">ورود به گردش تولید با همین QR</Link>
      {error&&<p role="alert" className="my-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {done&&<p role="status" className="my-4 flex gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700"><CheckCircle2/>دریافت ثبت شد.</p>}
      {kit&&<div className="mt-5 space-y-3 text-sm">
        <p><strong>دستور تولید:</strong> {kit.workOrder.orderNumber}</p><p><strong>کیت:</strong> {kit.sequence} — {kit.targetFinishedPieces} محصول هدف</p>
        <p><strong>انبار:</strong> {kit.sourceLocation.warehouse.name} / {kit.sourceLocation.name}</p><p><strong>تحویل‌گیرنده:</strong> {kit.receiver.fullName}</p>
        <p><strong>وضعیت:</strong> {kit.status==="ISSUED"?"از انبار خارج‌شده؛ در انتظار دریافت":kit.status==="ACCEPTED"?"دریافت تأییدشده":kit.status==="PREPARED"?"فقط رزرو؛ هنوز تحویل نشده":kit.status==="WAITING_MATERIALS"?"در انتظار تکمیل مواد؛ قابل تحویل نیست":"لغوشده"}</p>
        <div className="rounded-xl border p-3"><h2 className="mb-2 font-semibold">مواد ثبت‌شده برای بسته</h2>{kit.lines.map(l=><p key={l.id} className="border-t py-2 text-xs">{l.item.name} — بچ {l.batch.batchNumber} — {l.quantity} {l.item.baseUnit}</p>)}</div>
        {kit.status==="ISSUED"&&<button type="button" disabled={busy||done} onClick={()=>void accept()} className="w-full rounded-xl bg-blue-600 p-3 font-bold text-white disabled:opacity-50">تأیید می‌کنم مواد فوق را تحویل گرفتم</button>}
        {kit.status==="ACCEPTED"&&<div className="space-y-2"><p className="text-sm text-emerald-700">دریافت این بسته قبلاً ثبت شده است.</p><Link href={`/production/stations/scan?code=${encodeURIComponent(kit.qrCode)}`} className="block rounded-xl bg-blue-600 p-3 text-center text-sm font-bold text-white">ادامه مسیر تولید با همین QR</Link></div>}
      </div>}
    </section>
  </main>;
}
