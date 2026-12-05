"use client";
import { useState } from "react";
import { orderField, orderButton, orderMuted } from "@/components/orders/order-ui";
import { findQuotationOptions } from "./actions";
export default function QuoteLookup({kind,value,onChange}:{kind:"customer"|"item";value:string;onChange:(value:string)=>void}) {
  const [results,setResults]=useState<{code:string;name:string}[]>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [selected,setSelected]=useState("");
  async function search(){
    setBusy(true);setResults([]);setMessage("");
    try{const response=await findQuotationOptions(kind,value);setResults(response.options);setMessage(response.error||(!response.options.length?"موردی یافت نشد.":"حداکثر ۲۰ نتیجه؛ برای انتخاب روی نام کلیک کنید."));}
    catch{setMessage("جست‌وجو در دسترس نیست؛ دوباره تلاش کنید.");}finally{setBusy(false);}
  }
  return <div className="grid min-w-0 gap-1 text-sm">
    <label className="grid gap-1">{kind==="customer"?"مشتری فعال *":"محصول نهایی *"}<input className={orderField} value={value} required maxLength={128} disabled={busy} placeholder="نام برای جست‌وجو یا کد دقیق" onChange={e=>{onChange(e.target.value);setResults([]);setSelected("");setMessage("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(!busy&&value.trim().length>=2)void search();}}}/></label>
    <button type="button" className={`${orderButton} justify-self-start`} disabled={busy||value.trim().length<2} onClick={search}>{busy?"در حال جست‌وجو…":"جست‌وجو"}</button>
    {selected&&<p className={orderMuted}>{selected}</p>}
    {message&&<p aria-live="polite" className={orderMuted}>{message}</p>}
    {results.length>0&&<div className="grid max-h-52 gap-1 overflow-y-auto rounded-lg border border-[var(--ord-border)] p-1">{results.map(option=><button key={option.code} type="button" className="rounded-md px-2 py-2 text-start hover:bg-[var(--ord-subtle)]" onClick={()=>{onChange(option.code);setSelected(option.name);setResults([]);setMessage("");}}>{option.name} <span dir="ltr">({option.code})</span></button>)}</div>}
  </div>;
}
