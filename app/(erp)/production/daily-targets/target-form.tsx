"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
export default function TargetForm({assignmentId,revision,quantity,unit}:{assignmentId:string;revision:number;quantity:string;unit:string}){
  const router=useRouter();const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;const form=new FormData(e.currentTarget);setBusy(true);setMessage("");
    try{const r=await fetch("/api/production/daily-targets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({assignmentId,expectedRevision:revision,quantity:form.get("quantity"),note:form.get("note")})});const body=await r.json();if(!r.ok||body?.success!==true)throw new Error(typeof body?.error==="string"?body.error:"ثبت انجام نشد.");setMessage("هدف ثبت شد؛ در حال تازه‌سازی فهرست.");router.refresh();}
    catch(e){setMessage(e instanceof Error?e.message:"ثبت ناموفق بود؛ سوابق را بررسی کنید.");}finally{setBusy(false);}
  }
  return <form onSubmit={submit} className="mt-4 space-y-2 min-w-0"><label className="block text-sm min-w-0 max-w-full">هدف ({unit})<input name="quantity" defaultValue={quantity} inputMode="decimal" required maxLength={18} className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 mt-1"/></label><label className="block text-sm min-w-0 max-w-full">علت تعیین یا تغییر هدف<textarea name="note" required maxLength={500} className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 mt-1"/></label><button disabled={busy} className="rounded-lg bg-blue-700 px-4 py-2 text-sm text-white disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">{busy?"در حال ثبت...":revision?"ثبت نسخه جدید":"ثبت هدف"}</button>{message&&<p role="status" className="text-sm">{message}</p>}</form>;
}
