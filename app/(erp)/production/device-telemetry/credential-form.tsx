"use client";
import { useState, type FormEvent } from "react";
export default function CredentialForm({machineId,revision,enabled}:{machineId:string;revision:number;enabled:boolean}){
  const [action,setAction]=useState<"ISSUE"|"REVOKE">("ISSUE");
  const [note,setNote]=useState("");const [busy,setBusy]=useState(false);const [done,setDone]=useState(false);const [token,setToken]=useState<string|null>(null);const [error,setError]=useState("");
  async function submit(event:FormEvent){
    event.preventDefault();if(busy||done||note.trim().length<3)return;
    if(!window.confirm(action==="REVOKE"?"کلید فعلی ابطال و آخرین نمونه پاک می‌شود. ادامه؟":"کلید جدید، کلید قبلی را بی‌اعتبار و آخرین نمونه را پاک می‌کند. کلید فقط یک‌بار نمایش داده می‌شود. ادامه؟"))return;
    setBusy(true);setError("");
    try{const response=await fetch("/api/production/device-telemetry",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,machineId,expectedRevision:revision,note})});
      const result=await response.json() as {success?:boolean;error?:string;data?:{machineId:string;revision:number;enabled:boolean;token:string|null}};
      if(!response.ok||!result.success||!result.data||result.data.machineId!==machineId||(action==="ISSUE"&&!result.data.token))throw new Error(result.error||"نتیجه عملیات نامشخص است.");
      setToken(result.data.token);
    }catch(e){setError((e instanceof Error?e.message:"نتیجه عملیات نامشخص است.")+" قبل از تلاش مجدد صفحه را تازه کنید.");}
    finally{setDone(true);setBusy(false);}
  }
  return <form onSubmit={submit} className="space-y-2 rounded-xl border border-[var(--prd-border)] p-3 min-w-0">
    <fieldset disabled={busy||done} className="space-y-2 min-w-0"><label className="block text-sm min-w-0 max-w-full">عملیات<select className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 block" value={action} onChange={e=>setAction(e.target.value as "ISSUE"|"REVOKE")}><option value="ISSUE">{enabled?"تعویض کلید":"صدور کلید"}</option>{enabled&&<option value="REVOKE">ابطال کلید</option>}</select></label><label className="block text-sm min-w-0 max-w-full">دلیل<textarea required minLength={3} maxLength={500} className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 block" value={note} onChange={e=>setNote(e.target.value)}/></label><button type="submit" disabled={busy||done||note.trim().length<3} className="rounded-lg bg-blue-700 px-3 py-2 text-white disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">{busy?"در حال ثبت...":"ثبت"}</button></fieldset>
    {error&&<p role="alert" className="text-red-600 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
    {token&&<div className="space-y-2 min-w-0"><p className="font-medium">کلید جدید (فقط همین بار)؛ در تنظیمات امن رابط محلی ذخیره کنید.</p><input aria-label="کلید جدید دستگاه" dir="ltr" readOnly value={token} className="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 font-mono" onFocus={e=>e.currentTarget.select()}/><button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2" onClick={()=>setToken(null)}>پنهان کردن کلید</button></div>}
    {done&&<button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2" onClick={()=>window.location.reload()}>تازه‌سازی وضعیت</button>}
    {done&&!error&&action==="REVOKE"&&<p>کلید ابطال شد.</p>}
  </form>;
}
