"use client";
import {useActionState} from "react";
import {orderButton,orderField} from "@/components/orders/order-ui";
import {saveEvidence} from "../actions";
export default function EvidenceForm({quotationId,paymentId,revision,version,hasSayad,hasIssuer,hasFront,hasBack}:{quotationId:string;paymentId:string;revision:string;version:number;hasSayad:boolean;hasIssuer:boolean;hasFront:boolean;hasBack:boolean}){
 const [state,action,pending]=useActionState(saveEvidence,{error:""});
 return <form action={action} className="grid gap-3 rounded-xl border border-[var(--ord-border)] p-3">
 <input type="hidden" name="quotationId" value={quotationId}/><input type="hidden" name="paymentId" value={paymentId}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="version" value={version}/>
 {hasSayad?<input type="hidden" name="sayadId" value=""/>:<label>شناسه صیادی (۱۶ رقم)<input name="sayadId" className={orderField} maxLength={16} inputMode="numeric" dir="ltr"/></label>}
 {hasIssuer?<input type="hidden" name="issuerName" value=""/>:<label>نام صادرکننده / صاحب حساب<input name="issuerName" className={orderField} maxLength={200}/></label>}
 <div className="grid gap-2 sm:grid-cols-2"><label>تصویر روی چک{hasFront?<span className="block">قبلاً ثبت شده</span>:<input name="FRONT" type="file" accept="image/jpeg,image/png" className={orderField}/>}</label><label>تصویر پشت چک{hasBack?<span className="block">قبلاً ثبت شده</span>:<input name="BACK" type="file" accept="image/jpeg,image/png" className={orderField}/>}</label></div>
 <p className="text-xs opacity-80">JPEG یا PNG، هر تصویر حداکثر ۳۵۰ کیلوبایت. مستندات ثبت‌شده بازنویسی نمی‌شوند؛ فقط موارد ثبت‌نشده را وارد کنید.</p>
 <label className="flex gap-2"><input type="checkbox" name="confirm" value="yes" required/>صحت مستندات را تأیید می‌کنم.</label>{state.error&&<p role="alert" className="text-red-600">{state.error}</p>}<button disabled={pending} className={orderButton}>{pending?"در حال ثبت…":"ثبت مستندات چک"}</button></form>;
}
