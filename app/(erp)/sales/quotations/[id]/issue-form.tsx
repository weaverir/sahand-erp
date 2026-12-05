"use client";
import { useActionState } from "react";
import { orderPanel, orderPrimary } from "@/components/orders/order-ui";
import { issueSavedQuotation } from "../actions";
export default function IssueForm({id,revision}:{id:string;revision:string}) {
  const [state,action,pending]=useActionState(issueSavedQuotation,{error:""});
  return <form action={action} className={`${orderPanel} grid gap-3`}>
    <h2 className="font-black">نهایی‌سازی و ارجاع به حسابداری</h2>
    <p className="text-sm">چاپ نسخه پیشنهادی بدون ارجاع از بالای صفحه ممکن است. پس از توافق مشتری، نسخه ذخیره‌شده را ارجاع دهید؛ سند قفل می‌شود و در کارتابل مالی ظاهر خواهد شد.</p>
    <input type="hidden" name="id" value={id}/><input type="hidden" name="revision" value={revision}/>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" required name="confirm" value="yes" disabled={pending}/> مبلغ و اقلام ذخیره‌شده را بررسی کرده‌ام و ارجاع این نسخه به حسابداری را تأیید می‌کنم.</label>
    {state.error&&<p role="alert" className="text-sm text-red-600">{state.error}</p>}
    <button disabled={pending} className={`${orderPrimary} justify-self-start`}>{pending?"در حال ارجاع…":"نهایی‌سازی و ارسال به حسابداری"}</button>
  </form>;
}
