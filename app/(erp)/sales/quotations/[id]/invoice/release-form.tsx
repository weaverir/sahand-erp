"use client";
import { useActionState } from "react";
import { orderPanel, orderPrimary, orderField } from "@/components/orders/order-ui";
import { releaseInvoiceAction } from "./actions";
export default function ReleaseForm({id,revision,version}:{id:string;revision:string;version:number}){
  const [state,action,pending]=useActionState(releaseInvoiceAction,{error:""});
  return <form action={action} className={`${orderPanel} grid gap-3`}>
    <h2 className="font-black">تأیید نهایی فروش و ارسال به کارتابل تولید</h2>
    <p>اگر سفارش دستی یا CRM قبلاً ثبت شده است، شماره کامل همان سفارش را وارد کنید. فقط برای سفارش جدید این فیلد را خالی بگذارید. مبلغ قطعی و تخفیف‌ها در فاکتور مرتبط باقی می‌مانند.</p>
    <input type="hidden" name="id" value={id}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="version" value={version}/>
    <label>شماره سفارش ورودی (اختیاری)<input name="orderNumber" className={orderField} dir="ltr" placeholder="CRM-REF-001" maxLength={84}/></label>
    <label>موعد درخواستی مشتری (میلادی؛ برای سفارش موجود دقیقاً همان موعد)<input name="requestedDate" type="date" required className={orderField}/></label>
    <label>شرح تصمیم<textarea name="note" required minLength={3} maxLength={1000} className={orderField}/></label>
    <label className="flex items-center gap-2"><input type="checkbox" name="confirm" value="yes" required disabled={pending}/> صحت فاکتور، شرایط مالی و مرجع سفارش را بررسی کرده‌ام.</label>
    {state.error&&<p role="alert" className="text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending}>{pending?"در حال ثبت…":"تأیید و ارسال به تولید"}</button>
  </form>;
}
