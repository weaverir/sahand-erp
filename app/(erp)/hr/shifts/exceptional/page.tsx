"use client";

import Link from "next/link";
import { JalaliDateField } from "@/modules/shifts/jalali-date-field";
import { useState, type FormEvent } from "react";

type Target = {id:string;user:{id:string;fullName:string};organizationUnit:{name:string}};
type Shift = {id:string;title:string;reason:string;startsAt:string;endsAt:string;mandatory:boolean;status:string;version:number;reviewReason:string|null;cancellationReason:string|null;replacesShiftId:string|null;employeeAssignment:{user:{fullName:string};organizationUnit:{name:string}}};
const field = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const button = "rounded-xl bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const panel = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900";
const time = (v:string)=>new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",hour:"2-digit",minute:"2-digit"}).format(new Date(v));
async function request(url:string,init?:RequestInit) {
  const response=await fetch(url,{...init,cache:"no-store"});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error ?? "درخواست ناموفق بود");
  return data;
}
export default function ExceptionalShiftsPage() {
  const [date,setDate]=useState(()=>new Date(Date.now()+210*60000+86400000).toISOString().slice(0,10));
  const [loadedDate,setLoadedDate]=useState("");
  const [loadedFutureDate,setLoadedFutureDate]=useState(false);
  const [targets,setTargets]=useState<Target[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [rows,setRows]=useState<Shift[]>([]);
  const [title,setTitle]=useState("");
  const [start,setStart]=useState("07:00");
  const [end,setEnd]=useState("15:00");
  const [mandatory,setMandatory]=useState(true);
  const [reason,setReason]=useState("");
  const [decisionReason,setDecisionReason]=useState("");
  const [amendment,setAmendment]=useState<{id:string;start:string;end:string;title:string;mandatory:boolean}|null>(null);
  const futureDate=date===loadedDate&&loadedFutureDate;
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [truncated,setTruncated]=useState(false);
  const [query,setQuery]=useState("");
  const [canCreate,setCanCreate]=useState(false);
  const [canReview,setCanReview]=useState(false);
  const shown=targets.filter(t=>`${t.user.fullName} ${t.organizationUnit.name}`.includes(query));
  async function load(day:string,loadTargets=false) {
    setLoadedDate(""); setLoadedFutureDate(false); setRows([]);
    const data=await request(`/api/attendance/exceptional-shifts?workDate=${encodeURIComponent(day)}`);
    setCanCreate(data.canCreate===true);setCanReview(data.canReview===true);
    if(loadTargets&&data.canCreate===true){const directory=await request("/api/attendance/hr/shift-targets");setTargets(directory.employees);}
    setRows(data.rows);setTruncated(data.truncated);
    setLoadedFutureDate(data.isFutureDate===true);
    setLoadedDate(day);
  }
  async function refresh(){setBusy(true);setError("");setNotice("");try{await load(date,true);}catch(e){setError(e instanceof Error?e.message:"خطا");}finally{setBusy(false);}}
  async function create(event:FormEvent){event.preventDefault();if(busy||date!==loadedDate)return;setBusy(true);setError("");setNotice("");try{await request("/api/attendance/exceptional-shifts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({assignmentIds:selected,workDate:date,title,start,end,mandatory,reason})});setSelected([]);setReason("");setNotice("درخواست ثبت شد؛ تا تصویب، موظفی ایجاد نمی‌کند.");await load(date);}catch(e){setError(e instanceof Error?e.message:"خطا");}finally{setBusy(false);}}
  async function review(row:Shift,action:"APPROVE"|"REJECT"|"CANCEL"|"AMEND"){if(busy||date!==loadedDate||decisionReason.trim().length<5||(action==="AMEND"&&amendment?.id!==row.id))return;setBusy(true);setError("");setNotice("");try{await request("/api/attendance/exceptional-shifts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:row.id,version:row.version,action,reason:decisionReason,...(action==="AMEND"&&amendment?{start:amendment.start,end:amendment.end,title:amendment.title,mandatory:amendment.mandatory}:{})})});setDecisionReason("");setAmendment(null);setNotice("تصمیم ثبت شد.");await load(date);}catch(e){setError(e instanceof Error?e.message:"خطا");}finally{setBusy(false);}}
  return <main dir="rtl" className="mx-auto max-w-6xl space-y-4 p-4 text-slate-900 dark:text-slate-100">
    <header className={panel}><Link href="/hr/shifts" className="text-sm text-sky-700 dark:text-sky-300">بازگشت به مدیریت شیفت</Link><h1 className="mt-2 text-xl font-bold">شیفت‌های استثنایی تعطیلات</h1><p className="mt-1 text-sm opacity-75">درخواست موردی برای یک تاریخ؛ قالب‌های تکرارشونده تغییر نمی‌کنند. تأیید فقط توسط مدیر منابع انسانی.</p></header>
    <div className={panel}><p className="mb-2 text-sm">تاریخ اجرا (شمسی)</p><JalaliDateField className={field} value={date} disabled={busy} onChange={value=>{setDate(value);setLoadedDate("");setRows([]);setSelected([]);setAmendment(null);setNotice("");}}/><button type="button" className={`${button} mt-3`} disabled={!date||busy} onClick={()=>void refresh()}>بارگذاری تاریخ و کارکنان</button></div>
    {error&&<p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-rose-700 dark:text-rose-300">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-300">{notice}</p>}
    {date&&date===loadedDate&&<div className="grid gap-4 lg:grid-cols-2">{canCreate&&<form className={`${panel} space-y-3`} onSubmit={create}><h2 className="font-bold">درخواست جدید</h2><label className="block text-sm">عنوان<input className={field} required maxLength={150} value={title} onChange={e=>setTitle(e.target.value)}/></label><div className="grid grid-cols-2 gap-2"><label className="text-sm">شروع<input className={field} type="time" value={start} required onChange={e=>setStart(e.target.value)}/></label><label className="text-sm">پایان<input className={field} type="time" value={end} required onChange={e=>setEnd(e.target.value)}/></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mandatory} onChange={e=>setMandatory(e.target.checked)}/>حضور الزامی (پس از تصویب)</label><label className="block text-sm">جستجوی کارکنان یا واحد<input className={field} value={query} onChange={e=>setQuery(e.target.value)}/></label><p className="text-xs opacity-75">{selected.length} نفر انتخاب شده؛ حداکثر ۱۰۰ نفر. کارکنان واحد را می‌توان از فهرست انتخاب کرد.</p><div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-700">{shown.map(t=><label key={t.id} className="flex gap-2 text-sm"><input type="checkbox" checked={selected.includes(t.id)} disabled={!selected.includes(t.id)&&selected.length>=100} onChange={e=>setSelected(old=>e.target.checked?[...old,t.id]:old.filter(id=>id!==t.id))}/>{t.user.fullName} — {t.organizationUnit.name}</label>)}{!shown.length&&<p className="text-sm opacity-75">کارمندی در فهرست نیست.</p>}</div><label className="block text-sm">دلیل درخواست<textarea className={field} required minLength={5} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className={button} disabled={busy||!selected.length||start>=end||reason.trim().length<5}>ثبت درخواست</button><p className="text-xs opacity-75">فعلاً فقط شیفت‌های آینده داخل یک روز و تأیید جداگانه هر نفر پشتیبانی می‌شوند.</p></form>}
    <section className={`${panel} space-y-3`}><h2 className="font-bold">درخواست‌ها و بررسی منابع انسانی</h2>{canReview&&<label className="block text-sm">دلیل تصمیم<textarea className={field} maxLength={1000} value={decisionReason} onChange={e=>setDecisionReason(e.target.value)}/></label>}{truncated&&<p className="text-xs text-amber-700">فهرست محدود به ۵۰۰ رکورد است.</p>}{rows.map(row=><article key={row.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="font-semibold">{row.title} — {row.employeeAssignment.user.fullName}</p><p className="text-sm opacity-75">{row.employeeAssignment.organizationUnit.name} | {time(row.startsAt)} تا {time(row.endsAt)} | {row.mandatory?"الزامی":"اختیاری"}</p><p className="text-sm">{row.reason}</p><p className="text-sm">{({PENDING:"در انتظار تأیید",APPROVED:"مصوب",REJECTED:"رد شده",CANCELLED:"لغو شده"} as Record<string,string>)[row.status]??"نامعتبر"}</p>{row.cancellationReason&&<p className="text-sm text-rose-600 dark:text-rose-300">دلیل لغو: {row.cancellationReason}</p>}{row.replacesShiftId&&<p className="text-xs opacity-75">نسخه اصلاح‌شده برنامه قبلی</p>}{row.reviewReason&&<p className="text-sm opacity-75">{row.reviewReason}</p>}{canReview&&row.status==="PENDING"&&<div className="flex gap-2"><button className={button} type="button" disabled={busy||decisionReason.trim().length<5} onClick={()=>void review(row,"APPROVE")}>تأیید</button><button className="rounded-xl border border-rose-400 px-4 py-2 text-sm text-rose-700 disabled:opacity-50 dark:text-rose-300" type="button" disabled={busy||decisionReason.trim().length<5} onClick={()=>void review(row,"REJECT")}>رد</button></div>}{canReview&&futureDate&&row.status==="APPROVED"&&<div className="space-y-2"><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={()=>setAmendment({id:row.id,start:new Date(Date.parse(row.startsAt)+210*60000).toISOString().slice(11,16),end:new Date(Date.parse(row.endsAt)+210*60000).toISOString().slice(11,16),title:row.title,mandatory:row.mandatory})}>اصلاح برنامه</button><button type="button" className="rounded-xl border border-rose-400 px-3 py-2 text-sm text-rose-700 disabled:opacity-50 dark:text-rose-300" disabled={busy||decisionReason.trim().length<5} onClick={()=>{if(window.confirm("شیفت مصوب لغو شود؟"))void review(row,"CANCEL");}}>لغو شیفت</button></div>{amendment?.id===row.id&&<div className="space-y-2 rounded-xl border border-slate-300 p-3 dark:border-slate-700"><p className="text-xs opacity-75">با ثبت اصلاح، برنامه قبلی لغو و نسخه جدید به عنوان برنامه مصوب ثبت می‌شود. تغییر فقط برای همان فرد و تاریخ مجاز است.</p><label className="block text-sm">عنوان<input className={field} maxLength={150} value={amendment.title} onChange={e=>setAmendment({...amendment,title:e.target.value})}/></label><div className="grid grid-cols-2 gap-2"><label className="text-sm">شروع<input className={field} type="time" value={amendment.start} onChange={e=>setAmendment({...amendment,start:e.target.value})}/></label><label className="text-sm">پایان<input className={field} type="time" value={amendment.end} onChange={e=>setAmendment({...amendment,end:e.target.value})}/></label></div><label className="flex gap-2 text-sm"><input type="checkbox" checked={amendment.mandatory} onChange={e=>setAmendment({...amendment,mandatory:e.target.checked})}/>حضور الزامی</label><button type="button" className={button} disabled={busy||!amendment.start||!amendment.end||amendment.start>=amendment.end||amendment.title.trim().length<2||decisionReason.trim().length<5} onClick={()=>{if(window.confirm("نسخه جدید تصویب و جایگزین برنامه قبلی شود؟"))void review(row,"AMEND");}}>تصویب اصلاحیه</button><button type="button" className="px-3 text-sm" disabled={busy} onClick={()=>setAmendment(null)}>انصراف</button></div>}</div>}</article>)}{!rows.length&&<p className="text-sm opacity-75">درخواستی برای این تاریخ ثبت نشده است.</p>}</section></div>}
  </main>;
}
