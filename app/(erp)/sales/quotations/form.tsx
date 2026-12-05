"use client";
import { useActionState, useState } from "react";
import { orderPanel, orderField, orderPrimary, orderMuted, orderButton } from "@/components/orders/order-ui";
import { calculateQuotation, RELEASE_QUOTE_LINE_LIMIT, validateReleaseQuoteLines, type QuotationDraft } from "@/modules/sales/quotation-pricing-policy";
import { saveQuotationDraft, saveEditedQuotation } from "./actions";
import QuoteLookup from "./lookup";
type Line={key:number;sku:string;quantity:string;unitPrice:string;discountMode:"PERCENT"|"AMOUNT";discountValue:string};
const empty=(key:number):Line=>({key,sku:"",quantity:"1",unitPrice:"",discountMode:"PERCENT",discountValue:"0"});
const money=(value:string)=>new Intl.NumberFormat("fa-IR").format(BigInt(value));
export default function QuoteForm({id,initial,revision}:{id:string;initial?:QuotationDraft;revision?:string}) {
  const [state,action,pending]=useActionState(initial?saveEditedQuotation:saveQuotationDraft,{error:""});
  const [customerCode,setCustomer]=useState(initial?.customerCode??"");
  const [notes,setNotes]=useState(initial?.notes??"");
  const [vatEnabled,setVat]=useState(initial?.vatEnabled??false);
  const [lines,setLines]=useState<Line[]>(initial?initial.lines.map((line,key)=>({...line,key})):[empty(0)]);
  const [nextKey,setNextKey]=useState(initial?.lines.length??1);
  const payload={id,customerCode,notes,vatEnabled,lines:lines.map(({sku,quantity,unitPrice,discountMode,discountValue})=>({sku,quantity,unitPrice,discountMode,discountValue}))};
  let pricing:ReturnType<typeof calculateQuotation>|null=null;
  try {validateReleaseQuoteLines(payload.lines);pricing=calculateQuotation(payload);} catch { /* Invalid/incomplete input has no preview. */ }
  function patch(key:number,change:Partial<Omit<Line,"key">>) {setLines(prev=>prev.map(line=>line.key===key?{...line,...change}:line));}
  return <form action={action} className={`${orderPanel} grid gap-4`}>
    <h2 className="text-lg font-black">{initial?"ویرایش پیش‌نویس":"پیش‌نویس جدید"}</h2>
    <p className={orderMuted}>مشتری و محصول را با نام یا کد جست‌وجو کنید. حداکثر ۱۰ محصول متمایز؛ ثبت یا ویرایش پیش‌نویس هیچ سفارش یا رزروی ایجاد نمی‌کند.</p>
    <input type="hidden" name="payload" value={JSON.stringify(payload)}/>
    {revision&&<input type="hidden" name="revision" value={revision}/>}
    <fieldset disabled={pending} className="grid min-w-0 gap-4">
      <section className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-4"><h3 className="text-sm font-bold text-[var(--ord-accent)]">۱. اطلاعات خریدار</h3><QuoteLookup kind="customer" value={customerCode} onChange={setCustomer}/></section>
      <h3 className="text-sm font-bold text-[var(--ord-accent)]">۲. اقلام و تخفیف‌ها</h3>
      {lines.map((line,index)=><section key={line.key} className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">ردیف {(index+1).toLocaleString("fa-IR")}</h3><button type="button" className={orderButton} disabled={lines.length===1} onClick={()=>setLines(prev=>prev.filter(l=>l.key!==line.key))}>حذف ردیف</button></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.7fr)_repeat(4,minmax(0,1fr))]">
          <QuoteLookup kind="item" value={line.sku} onChange={sku=>patch(line.key,{sku})}/>
          <label className="grid gap-1 text-sm">تعداد *<input dir="ltr" inputMode="decimal" className={orderField} required maxLength={19} value={line.quantity} onChange={e=>patch(line.key,{quantity:e.target.value})}/></label>
          <label className="grid gap-1 text-sm">قیمت واحد (ریال) *<input dir="ltr" inputMode="numeric" className={orderField} required maxLength={14} value={line.unitPrice} onChange={e=>patch(line.key,{unitPrice:e.target.value})}/></label>
          <label className="grid gap-1 text-sm">نوع تخفیف<select className={orderField} value={line.discountMode} onChange={e=>patch(line.key,{discountMode:e.target.value==="AMOUNT"?"AMOUNT":"PERCENT",discountValue:"0"})}><option value="PERCENT">درصد</option><option value="AMOUNT">مبلغ کل ردیف (ریال)</option></select></label>
          <label className="grid gap-1 text-sm">مقدار تخفیف<input dir="ltr" inputMode="decimal" className={orderField} required maxLength={14} value={line.discountValue} onChange={e=>patch(line.key,{discountValue:e.target.value})}/></label>
        </div>
        {pricing&&<p className="text-sm">خالص ردیف: <b>{money(pricing.lines[index].net)}</b> ریال · تخفیف: {money(pricing.lines[index].discount)} ریال</p>}
      </section>)}
      <button type="button" className={`${orderButton} justify-self-start`} disabled={lines.length>=RELEASE_QUOTE_LINE_LIMIT} onClick={()=>{setLines(prev=>[...prev,empty(nextKey)]);setNextKey(prev=>prev+1);}}>افزودن ردیف</button>
      <h3 className="text-sm font-bold text-[var(--ord-accent)]">۳. مالیات و جمع مبلغ</h3>
      <label className="flex items-center gap-2 rounded-xl border border-[var(--ord-border)] p-3 text-sm font-bold"><input type="checkbox" checked={vatEnabled} onChange={e=>setVat(e.target.checked)}/> اعمال ارزش افزوده ۱۰٪ بر جمع خالص ردیف‌ها</label>
      <label className="grid gap-1 text-sm">توضیحات کوتاه<input className={orderField} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2000}/></label>
      {pricing?<div aria-live="polite" className="grid gap-2 rounded-xl bg-[var(--ord-subtle)] p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>جمع ناخالص: <b>{money(pricing.grossTotal)}</b> ریال</div><div>جمع تخفیف: <b>{money(pricing.discountTotal)}</b> ریال</div><div>جمع خالص: <b>{money(pricing.netTotal)}</b> ریال</div><div>ارزش افزوده: <b>{money(pricing.vatAmount)}</b> ریال</div><div className="border-t border-[var(--ord-border)] pt-3 text-xl font-black sm:col-span-2 lg:col-span-4">مبلغ نهایی: {money(pricing.total)} ریال</div>
      </div>:<p className={orderMuted}>برای نمایش مبلغ، حداکثر ۱۰ محصول متمایز با کدها و مقادیر معتبر وارد کنید. مبالغ ریالی صحیح و تخفیف درصدی بین صفر تا صد است.</p>}
    </fieldset>
    {state.error&&<p role="alert" className="text-sm font-bold text-red-600">{state.error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ord-border)] pt-4"><p className={orderMuted}>پس از ذخیره، نسخه چاپی و ارجاع مالی در صفحه سند در دسترس هستند.</p><button className={`${orderPrimary} justify-self-start`} disabled={pending||!pricing}>{pending?"در حال ثبت…":initial?"ذخیره تغییرات":"ثبت پیش‌نویس"}</button></div>
  </form>;
}
