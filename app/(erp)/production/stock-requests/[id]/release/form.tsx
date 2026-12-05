"use client";
import { useActionState } from "react";
import { orderField,orderPanel,orderPrimary,orderMuted } from "@/components/orders/order-ui";
import { approveStockRelease } from "./actions";
export default function StockReleaseForm({id,version,today,locations,receivers}:{id:string;version:number;today:string;locations:{id:string;name:string;code:string;warehouse:{name:string}}[];receivers:{id:string;fullName:string;username:string}[]}){
  const [state,action,pending]=useActionState(approveStockRelease,{error:""});
  return <form action={action} className={`${orderPanel} grid gap-3`}>
    <input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/>
    <h2 className="font-black">آزادسازی و تعیین نحوه رزرو</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">محل برداشت مواد *<select required name="locationId" className={orderField} defaultValue=""><option value="">انتخاب کنید</option>{locations.map(l=><option key={l.id} value={l.id}>{l.warehouse.name} / {l.name} ({l.code})</option>)}</select></label>
      <label className="grid gap-1 text-sm">تحویل‌گیرنده مجاز تولید *<select required name="receiverId" className={orderField} defaultValue=""><option value="">انتخاب کنید</option>{receivers.map(u=><option key={u.id} value={u.id}>{u.fullName} ({u.username})</option>)}</select></label>
      <label className="grid gap-1 text-sm">شروع برنامه‌ریزی‌شده (میلادی) *<input required type="date" min={today} name="start" className={orderField}/></label>
      <label className="grid gap-1 text-sm">پایان برنامه‌ریزی‌شده (میلادی) *<input required type="date" min={today} name="end" className={orderField}/></label>
    </div>
    <label className="grid gap-1 text-sm">توضیح آزادسازی *<textarea required name="note" minLength={3} maxLength={1000} rows={3} className={orderField}/></label>
    <label className="grid gap-1 text-sm">نحوه رزرو *<select name="mode" required defaultValue="RESERVE_AVAILABLE" className={orderField}><option value="RESERVE_AVAILABLE">رزرو مواد موجود و ثبت خودکار کسری</option><option value="FULL">فقط با پوشش کامل تمام کیت‌ها</option></select></label>
    <p className={orderMuted}>بازه فوق ورودی برنامه‌ریزی است، نه برنامه مصوب APS. در حالت رزرو مواد موجود، کیت ناقص قابل خروج نیست و کسری واقعی در کارتابل تأمین ثبت می‌شود. در حالت پوشش کامل، کسری هر کیت کل عملیات را متوقف می‌کند. خروج فیزیکی و تأیید خرید جداگانه‌اند.</p>
    {state.error&&<p role="alert" className="text-sm font-bold text-red-600">{state.error}</p>}
    <button className={`${orderPrimary} justify-self-start`} disabled={pending||!locations.length||!receivers.length}>{pending?"در حال آزادسازی…":"تأیید و آزادسازی دستور ساخت"}</button>
  </form>;
}
