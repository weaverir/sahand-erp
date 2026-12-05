"use client";
import { useActionState,useState } from "react";
import { orderField,orderButton } from "@/components/orders/order-ui";
import { saveDecision } from "../actions";
type Props={quotationId:string;revision:string;version:number;paymentId?:string;options:readonly {value:string;label:string}[]};
export default function DecisionForm({quotationId,revision,version,paymentId="",options}:Props){
  const [state,action,pending]=useActionState(saveDecision,{error:""});
  const [selected,setSelected]=useState(options[0]?.value??"");
  if(!options.length)return null;
  return <form action={action} className="grid gap-2 rounded-lg border border-[var(--ord-border)] p-3 text-sm">
    <input type="hidden" name="quotationId" value={quotationId}/><input type="hidden" name="revision" value={revision}/><input type="hidden" name="version" value={version}/><input type="hidden" name="paymentId" value={paymentId}/>
    <label>عملیات<select name="action" className={orderField} value={selected} onChange={e=>setSelected(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
    {selected==="TRANSFER"&&<label>نام دقیق طرف حساب دریافت‌کننده چک<input name="recipient" className={orderField} required maxLength={200}/></label>}
    <label>دلیل و مستندات تصمیم<input name="reason" className={orderField} required maxLength={500}/></label>
    <label className="flex gap-2"><input type="checkbox" name="confirm" value="yes" required/>اطلاعات را بررسی و تصمیم را تأیید می‌کنم.</label>
    {state.error&&<p role="alert" className="text-red-600">{state.error}</p>}<button className={`${orderButton} justify-self-start`} disabled={pending}>{pending?"در حال ثبت…":"ثبت تصمیم"}</button>
  </form>;
}
