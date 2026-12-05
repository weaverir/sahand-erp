"use client";
import { useState, type FormEvent } from "react";
import type { MaintenanceAction, MaintenanceKind } from "@/modules/production/maintenance-policy";
const field="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50 block mt-1";
const labels:Record<MaintenanceAction,string>={START:"پذیرش مسئولیت و شروع تعمیر",COMPLETE:"ثبت پایان تعمیر و ارسال برای بررسی",RETURN:"رد نتیجه و ارجاع مجدد",RESET:"بازگرداندن پرونده برای تخصیص تکنسین دیگر",RELEASE:"تأیید مستقل و آزادسازی دستگاه"};
type Props={machines:{id:string;name:string;code:string}[];ticket?:{id:string;revision:number};actions:MaintenanceAction[]};
export default function MaintenanceActionForm({machines,ticket,actions}:Props){
  const [machineId,setMachineId]=useState("");const [kind,setKind]=useState<MaintenanceKind>("CORRECTIVE");
  const [action,setAction]=useState<MaintenanceAction|"">("");const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [mustRefresh,setMustRefresh]=useState(false);
  const valid=note.trim().length>=3&&(ticket?!!action:!!machineId);
  async function submit(e:FormEvent){
    e.preventDefault();if(busy||mustRefresh||!valid)return;
    if(!window.confirm(ticket&&action==="RELEASE"?"از نتیجه آزمون عملی و ایمن بودن بازگشت دستگاه به سرویس اطمینان دارید؟":"ثبت این عملیات را تأیید می‌کنید؟"))return;
    setBusy(true);setError("");
    try{
      const body=ticket?{action,ticketId:ticket.id,expectedRevision:ticket.revision,note}:{action:"REQUEST",machineId,kind,note};
      const r=await fetch("/api/production/maintenance",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify(body)});
      const data=await r.json() as {success?:boolean;message?:string;error?:string;data?:{id:string}};
      if(!r.ok||data.success===false||!data.data?.id)throw new Error(data.message||data.error||"نتیجه ثبت مشخص نیست.");
      window.location.assign(new URL(`/production/maintenance?status=ALL&ticketId=${encodeURIComponent(data.data.id)}`, window.location.origin).href);
    }catch(e){setMustRefresh(true);setError((e instanceof Error?e.message:"نتیجه ثبت مشخص نیست.")+" پیش از تلاش مجدد صفحه را تازه کنید.");}finally{setBusy(false);}
  }
  if(ticket&&!actions.length)return null;
  return <form onSubmit={submit} className="space-y-3 rounded-xl border border-[var(--prd-border)] p-4 min-w-0">
    <fieldset disabled={busy||mustRefresh} className="space-y-3 min-w-0">
      {ticket?<label>عملیات<select required className={field} value={action} onChange={e=>setAction(e.target.value as MaintenanceAction|"")}><option value="">انتخاب عملیات</option>{actions.map(a=><option key={a} value={a}>{labels[a]}</option>)}</select></label>:<><label>دستگاه<select required className={field} value={machineId} onChange={e=>setMachineId(e.target.value)}><option value="">انتخاب دستگاه</option>{machines.map(m=><option key={m.id} value={m.id}>{m.code} ـ {m.name}</option>)}</select></label><label>نوع درخواست<select className={field} value={kind} onChange={e=>setKind(e.target.value as MaintenanceKind)}><option value="CORRECTIVE">خرابی / تعمیر اصلاحی</option><option value="PREVENTIVE">سرویس پیشگیرانه ـ شروع توقف اکنون</option></select></label><p className="text-sm text-amber-600 group-data-[theme=dark]/theme:text-amber-300">ثبت درخواست، دستگاه را در ERP از تخصیص جدید خارج می‌کند. این فرمان خاموش‌کردن فیزیکی دستگاه نیست.</p></>}
      <label>شرح عیب، کار انجام‌شده یا نتیجه آزمون<textarea className={field} required minLength={3} maxLength={1000} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <button type="submit" className="rounded-xl bg-blue-700 px-4 py-2 text-white disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500" disabled={!valid||busy||mustRefresh}>{busy?"در حال ثبت...":"ثبت عملیات"}</button>
    </fieldset>
    {error&&<p role="alert" className="text-red-600 group-data-[theme=dark]/theme:text-red-300 text-sm">{error}</p>}{mustRefresh&&<button type="button" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2" onClick={()=>window.location.reload()}>تازه‌سازی صفحه</button>}
  </form>;
}
