"use client";
import { useActionState, useState } from "react";
import { orderField, orderPanel, orderPrimary, orderMuted } from "@/components/orders/order-ui";
import { submitProductRequest, decideProductRequest } from "./actions";
export function ProductRequestForm({ id }: {id:string}) {
  const [state,action,pending]=useActionState(submitProductRequest,{error:""});
  const [title,setTitle]=useState("");
  const [spec,setSpec]=useState("");
  const [sku,setSku]=useState("");
  return <form action={action} className={`${orderPanel} grid gap-3`}>
    <h2 className="font-black">ثبت درخواست فنی جدید</h2>
    <p className={orderMuted}>برای محصول تعریف‌نشده کد کالا را خالی بگذارید؛ برای تکمیل BOM یا مسیر ساخت محصول موجود، کد همان محصول را وارد کنید.</p>
    <input type="hidden" name="id" value={id}/>
    <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium">نام یا موضوع محصول *<input className={orderField} name="title" minLength={3} maxLength={150} required value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label className="grid gap-1 text-sm font-medium">کد محصول موجود (اختیاری)<input className={orderField} name="targetSku" maxLength={100} value={sku} onChange={e=>setSku(e.target.value)}/></label></div>
    <label className="grid gap-1 text-sm font-medium">شرح فنی و مشخصات درخواستی *<textarea className={orderField} name="specification" rows={4} minLength={5} maxLength={3000} required value={spec} onChange={e=>setSpec(e.target.value)} placeholder="نوع کانکتور، طول، توان، جنس، بسته‌بندی و سایر نیازها…"/></label>
    {state.error&&<p role="alert" className="text-sm font-bold text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending}>{pending?"در حال ثبت…":"ارسال درخواست به تولید"}</button>
  </form>;
}
export function ProductReviewForm({id,version,status,targetSku}:{id:string;version:number;status:string;targetSku:string|null}) {
  const [state,action,pending]=useActionState(decideProductRequest,{error:""});
  const [decision,setDecision]=useState(status==="SUBMITTED"?"IN_REVIEW":"COMPLETED");
  const [reason,setReason]=useState("");
  const [sku,setSku]=useState(targetSku??"");
  return <form action={action} className="mt-3 grid gap-2 rounded-xl border border-[var(--ord-border)] p-3">
    <input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/>
    <label className="grid gap-1 text-sm">تصمیم<select name="action" className={orderField} value={decision} onChange={e=>setDecision(e.target.value)}>{status==="SUBMITTED"&&<option value="IN_REVIEW">در دست بررسی</option>}<option value="COMPLETED">تکمیل و اتصال به محصول مصوب</option><option value="REJECTED">رد درخواست</option></select></label>
    {decision==="COMPLETED"?<label className="grid gap-1 text-sm">کد محصول نهایی مصوب *<input className={orderField} name="resolvedSku" value={sku} onChange={e=>setSku(e.target.value)} maxLength={100} required/></label>:<input type="hidden" name="resolvedSku" value=""/>}
    <label className="grid gap-1 text-sm">دلیل یا گزارش بررسی *<textarea className={orderField} name="reason" rows={2} minLength={3} maxLength={1000} required value={reason} onChange={e=>setReason(e.target.value)}/></label>
    {state.error&&<p role="alert" className="text-sm text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending}>{pending?"در حال ثبت…":"ثبت نتیجه بررسی"}</button>
  </form>;
}
