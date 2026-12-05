"use client";
import { useActionState, useState } from "react";
import { orderField, orderPanel, orderPrimary, orderMuted, orderButton } from "@/components/orders/order-ui";
import { STOCK_REQUEST_MAX_PIECES } from "@/modules/sales/stock-production-request-policy";
import { submitStockRequest, decideStockRequest, findStockRequestProducts } from "./actions";
export function StockRequestForm({id,today}:{id:string;today:string}){
  const [state,action,pending]=useActionState(submitStockRequest,{error:""});
  const [product,setProduct]=useState<{sku:string;name:string}|null>(null);
  const [query,setQuery]=useState("");
  const [options,setOptions]=useState<{sku:string;name:string}[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  async function search(){
    setBusy(true);setOptions([]);setProduct(null);setMessage("");
    try{const result=await findStockRequestProducts(query);setOptions(result.options);setMessage(result.error||(!result.options.length?"محصولی یافت نشد.":"محصول موردنظر را انتخاب کنید."));}
    catch{setMessage("جست‌وجو ناموفق بود؛ دوباره تلاش کنید.");}finally{setBusy(false);}
  }
  const [quantity,setQuantity]=useState("");
  const [requestedDate,setRequestedDate]=useState("");
  const [reason,setReason]=useState("");
  return <form action={action} className={`${orderPanel} grid gap-3`}>
    <h2 className="font-black">ثبت درخواست تولید برای موجودی انبار</h2>
    <p className={orderMuted}>محصول نهایی شمارشی را با نام یا کد جست‌وجو و انتخاب کنید. موعد موردنیاز، تاریخ قطعی تولید نیست. سقف آزمایشی هر درخواست ۲۰۰۰ عدد است.</p>
    <input type="hidden" name="id" value={id}/>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="grid min-w-0 gap-2 sm:col-span-3">
        <label className="grid gap-1 text-sm">محصول نهایی *<input className={orderField} maxLength={100} value={query} disabled={busy||pending} placeholder="نام محصول یا کد کالا" onChange={e=>{setQuery(e.target.value);setProduct(null);setOptions([]);setMessage("");}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();if(!busy&&!pending&&query.trim().length>=2)void search();}}}/></label>
        <button type="button" className={`${orderButton} justify-self-start`} disabled={busy||pending||query.trim().length<2} onClick={search}>{busy?"در حال جست‌وجو…":"جست‌وجوی محصول"}</button>
        <input type="hidden" name="sku" value={product?.sku??""}/>
        {message&&<p aria-live="polite" className={orderMuted}>{message}</p>}
        {options.length>0&&<div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-[var(--ord-border)] p-2">{options.map(option=><button type="button" key={option.sku} className={`${orderButton} justify-between text-start`} disabled={pending} onClick={()=>{setProduct(option);setQuery(option.name);setOptions([]);setMessage("");}}><span>{option.name}</span><span dir="ltr">{option.sku}</span></button>)}</div>}
        {product&&<p className="rounded-lg bg-[var(--ord-subtle)] p-3 text-sm">انتخاب‌شده: <b>{product.name}</b> <span dir="ltr">({product.sku})</span></p>}
      </div>
      <label className="grid gap-1 text-sm">تعداد (عدد) *<input className={orderField} name="quantity" type="number" min={1} max={STOCK_REQUEST_MAX_PIECES} step={1} required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>
      <label className="grid gap-1 text-sm">موعد موردنیاز (میلادی، اختیاری)<input className={orderField} name="requestedDate" type="date" min={today} value={requestedDate} onChange={e=>setRequestedDate(e.target.value)}/></label>
    </div>
    <label className="grid gap-1 text-sm">دلیل درخواست *<textarea className={orderField} name="reason" minLength={3} maxLength={2000} required rows={3} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    {state.error&&<p role="alert" className="text-sm font-bold text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending||busy||!product}>{pending?"در حال ثبت…":"ارسال درخواست به تولید"}</button>
  </form>;
}
export function StockReviewForm({id,version}:{id:string;version:number}){
  const [state,action,pending]=useActionState(decideStockRequest,{error:""});
  const [decision,setDecision]=useState("");
  const [reason,setReason]=useState("");
  return <form action={action} className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-3">
    <input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/>
    <label className="grid gap-1 text-sm">تصمیم *<select name="action" className={orderField} value={decision} onChange={e=>setDecision(e.target.value)} required><option value="">انتخاب کنید</option><option value="APPROVED">تأیید تقاضا برای برنامه‌ریزی بعدی</option><option value="REJECTED">رد درخواست</option></select></label>
    <label className="grid gap-1 text-sm">دلیل تصمیم *<textarea className={orderField} name="reason" rows={2} minLength={3} maxLength={1000} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <p className={orderMuted}>تأیید تقاضا در این مرحله دستور ساخت یا رزرو انبار ایجاد نمی‌کند.</p>
    {state.error&&<p role="alert" className="text-sm text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending||!decision}>{pending?"در حال ثبت…":"ثبت تصمیم"}</button>
  </form>;
}
