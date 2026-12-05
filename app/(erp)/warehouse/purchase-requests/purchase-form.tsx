"use client";
import { useState, useRef, type FormEvent } from "react";
import Link from "next/link";
import type { PurchaseDecision } from "@/modules/warehouse/purchase-request-policy";
const field="block w-full rounded-xl border border-slate-400/30 bg-transparent px-3 py-2 mt-1";
const labels={APPROVE:"تأیید درخواست",REJECT:"رد درخواست",CANCEL:"لغو درخواست"};
export default function PurchaseForm({ticket,actions=[],prefillSku}:{ticket?:{id:string;revision:number};actions?:PurchaseDecision[];prefillSku?:string}){
  const [sku,setSku]=useState(prefillSku??"");const [supplierCode,setSupplier]=useState("");const [quantity,setQuantity]=useState("");const [note,setNote]=useState("");const [action,setAction]=useState<PurchaseDecision|"">("");const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [locked,setLocked]=useState(false);
  const [lockedId,setLockedId]=useState<string|null>(null);const requestId=useRef<string|null>(null);const pending=useRef(false);
  async function submit(e:FormEvent){
    e.preventDefault();if(pending.current||locked||note.trim().length<3||(ticket&&!action))return;
    if(!window.confirm("ثبت این عملیات را تأیید می‌کنید؟ این عملیات موجودی یا پرداخت ایجاد نمی‌کند."))return;
    pending.current=true;setBusy(true);setError("");
    try{
      const body=ticket?{action,requestId:ticket.id,expectedRevision:ticket.revision,note}:{action:"REQUEST",requestId:requestId.current??(requestId.current=crypto.randomUUID()),sku,supplierCode,quantity,note};
      const r=await fetch("/api/warehouse/purchase-requests",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify(body)});
      const data=await r.json() as {success?:boolean;message?:string;error?:string;data?:{id:string}};
      if(!r.ok||data.success===false||!data.data?.id){if(r.status===400||r.status===422){requestId.current=null;throw new Error(data.message||data.error||"ورودی نامعتبر است.");}setLocked(true);throw new Error(data.message||data.error||"نتیجه ثبت مشخص نیست.");}
      setLocked(true);window.location.assign(new URL(`/warehouse/purchase-requests?status=ALL&requestId=${encodeURIComponent(data.data.id)}`, window.location.origin).href);
    }catch(e){if(requestId.current||ticket){setLocked(true);setLockedId(requestId.current); }setError(e instanceof Error?e.message:"نتیجه ثبت مشخص نیست.");}finally{pending.current=false;setBusy(false);}
  }
  return <form onSubmit={submit} className="rounded-xl border border-slate-400/25 p-4 space-y-3"><fieldset disabled={busy||locked} className="space-y-3">
    {ticket?<label>تصمیم<select className={field} required value={action} onChange={e=>setAction(e.target.value as PurchaseDecision|"")}><option value="">انتخاب</option>{actions.map(a=><option key={a} value={a}>{labels[a]}</option>)}</select></label>:<>{prefillSku&&<p className="text-sm opacity-80">کد کالا از لینک پیشنهادی MRP آمده است؛ مقدار، واحد و خریدهای جاری را دوباره بررسی کنید. هیچ مقداری خودکار ثبت نشده است.</p>}<label>کد دقیق کالا<input className={field} required maxLength={128} value={sku} onChange={e=>setSku(e.target.value)}/></label><label>کد دقیق تأمین‌کننده پیشنهادی<input className={field} required maxLength={128} value={supplierCode} onChange={e=>setSupplier(e.target.value)}/></label><label>مقدار در واحد پایه ثبت‌شده کالا<input className={field} dir="ltr" inputMode="decimal" required maxLength={19} value={quantity} onChange={e=>setQuantity(e.target.value)}/></label><p className="text-sm opacity-80">کدها و واحد پایه را از اطلاعات کالا و تأمین‌کننده بررسی کنید. تأمین‌کننده پیشنهادی به معنای سفارش قطعی نیست.</p></>}
    <label>شرح نیاز یا دلیل تصمیم<textarea className={field} required minLength={3} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label><button className="rounded-xl bg-blue-600 px-4 py-2 text-white disabled:opacity-50" disabled={busy||locked}>{busy?"در حال ثبت...":"ثبت"}</button></fieldset>
    {error&&<p role="alert" className="text-red-600">{error}</p>}{locked&&<p className="text-sm">پیش از ثبت دوباره، نتیجه را در فهرست درخواست‌ها بررسی کنید. {lockedId&&<Link className="underline" href={`/warehouse/purchase-requests?status=ALL&requestId=${encodeURIComponent(lockedId)}`}>بررسی شناسه درخواست</Link>}</p>}
  </form>;
}
