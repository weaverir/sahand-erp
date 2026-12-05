"use client";
import {useState} from "react";
import {JalaliDatePicker} from "@/components/jalali-date-picker";
import {orderPanel,orderPrimary,orderMuted} from "@/components/orders/order-ui";
export default function RangeForm({mode,from,to}:{mode:"all"|"range";from:string;to:string}){
  const [selected,setSelected]=useState(mode),[start,setStart]=useState(from),[end,setEnd]=useState(to);
  return <form method="get" className={`${orderPanel} grid gap-3`}><h2 className="font-bold">بازه صدور فاکتورها (تقویم شمسی)</h2><div className="flex flex-wrap gap-4 text-sm"><label><input type="radio" name="mode" value="all" checked={selected==="all"} onChange={()=>setSelected("all")}/> همه تاریخ‌ها</label><label><input type="radio" name="mode" value="range" checked={selected==="range"} onChange={()=>setSelected("range")}/> بازه دلخواه</label></div>{selected==="range"&&<div className="grid gap-3 sm:grid-cols-2"><div>از تاریخ<JalaliDatePicker value={start} onChange={v=>{setStart(v);if(end&&end<v)setEnd("");}}/><input type="hidden" name="from" value={start}/></div><div>تا تاریخ<JalaliDatePicker value={end} onChange={setEnd} min={start||undefined}/><input type="hidden" name="to" value={end}/></div></div>}<p className={orderMuted}>بازه بر اساس تاریخ صدور فاکتور است، نه تاریخ دریافت وجه؛ وضعیت پرداخت‌ها مربوط به زمان مشاهده گزارش است.</p><button disabled={selected==="range"&&(!start||!end||start>end)} className={`${orderPrimary} justify-self-start`}>نمایش صورتحساب</button></form>;
}
