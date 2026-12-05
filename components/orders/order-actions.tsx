"use client";
import { useState, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, X, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import CatalogPicker from "./catalog-picker";
import type { Desk } from "@/modules/sales/order-policy";
import { orderField as field, orderPrimary as primary, orderButton as secondary, orderMuted } from "./order-ui";
type Props={desk:Desk;order?:{id:string;revision:number}};
export default function OrderActions({desk,order}:Props){
  const router=useRouter();
  const [rows,setRows]=useState([1]);const [formVersion,setFormVersion]=useState(0);const nextId=useRef(2);
  const [action,setAction]=useState(desk==='sales'?'SALES_REJECT':'PROPOSE');
  const [busy,setBusy]=useState(false);const lock=useRef(false);
  const [error,setError]=useState('');const [success,setSuccess]=useState('');
  const path=desk==='sales'?'/sales/orders':'/production/incoming-orders';
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(lock.current)return;
    const element=e.currentTarget;const form=new FormData(element);const value=(k:string)=>String(form.get(k)??'');
    const payload=order?{action,orderId:order.id,revision:order.revision,note:value('note'),...(action==='PROPOSE'?{start:value('start'),delivery:value('delivery')}:{})}:{action:'CREATE',reference:value('reference'),customerCode:value('customerCode'),requestedDate:value('requestedDate'),lines:rows.map(id=>({sku:value(`sku-${id}`),quantity:value(`quantity-${id}`),unitPrice:value(`price-${id}`)}))};
    if(!order&&(!value('customerCode')||rows.some(id=>!value(`sku-${id}`)))){setError('مشتری و همه محصولات را از نتایج جست‌وجو انتخاب کنید.');return;}
    lock.current=true;setBusy(true);setError('');setSuccess('');
    try{const r=await fetch('/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const body=await r.json();if(!r.ok||!body.success)throw new Error(typeof body.error==='string'?body.error:'ثبت ناموفق بود.');setSuccess('ثبت شد.');if(!order){element.reset();setRows([1]);setFormVersion(v=>v+1);setSuccess('');}router.replace(`${path}?stage=ALL&id=${encodeURIComponent(body.data.id)}#order-detail`);router.refresh();}catch(err){setError(err instanceof Error?err.message:'ارتباط برقرار نشد.');}finally{lock.current=false;setBusy(false);}
  }
  return <form onSubmit={submit} className="space-y-4"><fieldset key={formVersion} disabled={busy||!!success} className="min-w-0 space-y-4 disabled:opacity-70">
    {!order?<>
      <p className={orderMuted}>ورود دستی سفارش دریافتی (فقط پیش‌نویس؛ تأیید و ارسال از فاکتور نهایی). ارتباط عملیاتی سایت مستقل CRM هنوز نیازمند راه‌اندازی است. مشتری و محصول را با نام یا کد جست‌وجو کنید؛ مبلغ واحد به ریال است.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="min-w-0 space-y-1 text-sm"><span>مرجع یکتای سفارش</span><input name="reference" required maxLength={80} pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,79}" className={field} dir="ltr" placeholder="REF-001"/></label>
        <CatalogPicker kind="customer" name="customerCode" label="مشتری"/>
        <label className="min-w-0 space-y-1 text-sm"><span>موعد درخواستی (میلادی)</span><input name="requestedDate" required type="date" className={field}/></label>
      </div>
      <div className="space-y-3">{rows.map((id,i)=><div key={id} className="grid min-w-0 gap-3 rounded-xl border border-[var(--ord-border)] bg-[var(--ord-subtle)] p-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
        <CatalogPicker kind="product" name={`sku-${id}`} label={`محصول ${i+1}`}/>
        <label className="min-w-0 space-y-1 text-sm"><span>تعداد / مقدار</span><input name={`quantity-${id}`} className={field} required inputMode="decimal" dir="ltr"/></label>
        <label className="min-w-0 space-y-1 text-sm"><span>قیمت واحد (ریال)</span><input name={`price-${id}`} className={field} required inputMode="decimal" dir="ltr"/></label>
        {rows.length>1&&<button type="button" aria-label={`حذف ردیف ${i+1}`} className={secondary} onClick={()=>setRows(old=>old.filter(x=>x!==id))}><X size={16}/></button>}
      </div>)}</div>
      <button type="button" disabled={rows.length>=10} className={secondary} onClick={()=>{const id=nextId.current++;setRows(old=>[...old,id]);}}><Plus size={16}/>افزودن محصول</button>
    </>:<>
      {desk==='sales'&&<p className={orderMuted}>برای تأیید و ارسال، از بخش فاکتور نهایی اقدام و شماره همین سفارش را وارد کنید. <Link href="/sales/quotations/issued" className="underline">پیش‌فاکتورهای صادرشده</Link></p>}
      <label className="block space-y-1 text-sm"><span>اقدام</span><select className={field} value={action} onChange={e=>setAction(e.target.value)}>{desk==='sales'?<><option value="SALES_REJECT">رد سفارش فروش</option></>:<><option value="PROPOSE">ثبت پیشنهاد زمان‌بندی (غیرقطعی)</option><option value="RETURN">بازگرداندن به فروش با دلیل</option></>}</select></label>
      {action==='PROPOSE'&&<div className="grid gap-3 sm:grid-cols-2"><label className="min-w-0 space-y-1 text-sm"><span>شروع پیشنهادی (میلادی)</span><input name="start" className={field} type="date" required/></label><label className="min-w-0 space-y-1 text-sm"><span>تحویل پیشنهادی (میلادی)</span><input name="delivery" className={field} type="date" required/></label></div>}
      <label className="block space-y-1 text-sm"><span>شرح تصمیم و دلیل</span><textarea name="note" className={field} minLength={3} maxLength={1000} rows={3} required/></label>
      <p className={orderMuted}>تصمیم ثبت‌شده در این مرحله قابل بازنویسی نیست. پیشنهاد زمان‌بندی باعث رزرو موجودی، خرید یا تعهد قطعی نمی‌شود.</p>
    </>}
    <button type="submit" className={primary}>{busy&&<Loader2 size={16} className="animate-spin"/>}{order?'ثبت تصمیم':'ثبت سفارش در کارتابل'}</button>
    </fieldset>
    {error&&<p role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/40 p-3 text-sm text-red-600 group-data-[theme=dark]/theme:text-red-300"><AlertCircle size={18}/>{error}</p>}
    {success&&<p role="status" className="flex gap-2 text-sm text-teal-600 group-data-[theme=dark]/theme:text-teal-300"><CheckCircle2 size={18}/>{success} در صورت نیاز صفحه را تازه کنید.</p>}
  </form>;
}
