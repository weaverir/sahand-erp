"use client";
import { useActionState } from "react";
import { orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { issueInvoiceAction } from "./actions";
export default function InvoiceForm({id,revision,version}:{id:string;revision:string;version:number}){
  const [state,action,pending]=useActionState(issueInvoiceAction,{error:""});
  return <form action={action} className={`${orderPanel} grid gap-3`}><h2 className="font-black">صدور فاکتور نهایی</h2><p>این سند قطعی و غیرقابل ویرایش است؛ هنوز سفارش به تولید ارسال نمی‌شود.</p><input type="hidden" name="id" value={id}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="version" value={version}/><label className="flex items-center gap-2"><input type="checkbox" name="confirm" value="yes" required disabled={pending}/> اقلام، مبلغ و تأیید مالی این نسخه را بررسی کرده‌ام.</label>{state.error&&<p role="alert" className="text-red-600">{state.error}</p>}<button className={`${orderPrimary} justify-self-start`} disabled={pending}>{pending?"در حال صدور…":"صدور فاکتور نهایی"}</button></form>;
}
