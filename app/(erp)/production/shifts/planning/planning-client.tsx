"use client";
import { productionTheme } from "@/components/production/production-ui";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, RefreshCw, ShieldCheck, Users } from "lucide-react";

type Machine={id:string;code:string;name:string;status:string;workCenterCode:string;managedAssignments:boolean};
type Step={id:string;sequence:number;operationName:string;workCenterCode:string|null};
type Assignment={id:string;machineId:string;operatorUserId:string;routingStepId:string|null;allocationMode:string;operator:{fullName:string};machine:{name:string}};
type Session={id:string;workOrderId:string;workDate:string;startsAt:string;endsAt:string;workOrder:{orderNumber:string};workShift:{name:string};assignments:Assignment[]};
type Person={id:string;fullName:string};
type Overview={machines:Machine[];sessions:Session[];employees:Person[];workOrders:{id:string;routingVersion:{steps:Step[]}}[]};
type Candidate={exceptionalShiftId?:string|null;operatorUserId:string;fullName:string;eligible:boolean;reasons:string[];usedMachines:number;maxMachines:number;live:boolean;present:boolean};
type Preview={managed:boolean;candidates:Candidate[];recommendedOperatorUserId:string|null};
const panel="p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const field="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const button="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500";
const overviewUrl="/api/production/execution/overview";
const url="/api/production/execution/planning";
async function api<T>(path:string,method="GET",body?:unknown,signal?:AbortSignal):Promise<T> {
  const res=await fetch(path,{method,signal,cache:"no-store",credentials:"same-origin",headers:body===undefined?undefined:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const json=await res.json() as {success:boolean;data:T;error?:string};
  if(!res.ok||!json.success)throw new Error(json.error||"درخواست ناموفق بود.");
  return json.data;
}
function message(e:unknown){return e instanceof Error?e.message:"عملیات ناموفق بود.";}
export default function PlanningClient({canManage,canApprove}:{canManage:boolean;canApprove:boolean}) {
  const [data,setData]=useState<Overview|null>(null);
  const [error,setError]=useState("");const [notice,setNotice]=useState("");const [busy,setBusy]=useState(false);
  const [sessionId,setSessionId]=useState("");const [machineId,setMachineId]=useState("");const [routingStepId,setRoutingStepId]=useState("");
  const [operatorUserId,setOperatorUserId]=useState("");const [maxMachines,setMaxMachines]=useState("1");const [reason,setReason]=useState("");
  const [preview,setPreview]=useState<Preview|null>(null);const [replaceId,setReplaceId]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    void api<Overview>(overviewUrl,"GET",undefined,controller.signal).then(value=>{if(!controller.signal.aborted)setData(value);}).catch(e=>{if(!controller.signal.aborted)setError(message(e));});
    return()=>controller.abort();
  },[]);
  const session=data?.sessions.find(s=>s.id===sessionId);
  const steps=data?.workOrders.find(o=>o.id===session?.workOrderId)?.routingVersion.steps??[];
  const machine=data?.machines.find(m=>m.id===machineId);
  const current=session?.assignments.find(a=>a.id===replaceId);
  const valid=!!session&&!!machine&&steps.some(s=>s.id===routingStepId&&(!s.workCenterCode||s.workCenterCode===machine.workCenterCode));
  const key={sessionId,machineId,routingStepId};
  const clear=()=>{setPreview(null);setError("");setNotice("");};
  async function refresh(){
    if(busy)return;setBusy(true);clear();
    try{setData(await api<Overview>(overviewUrl));}catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function inspect(){
    if(busy||!valid)return;setBusy(true);clear();
    try{setPreview(await api<Preview>(`${url}?${new URLSearchParams(key)}`));}catch(e){setError(message(e));}finally{setBusy(false);}
  }
  async function write(method:string,body:unknown){
    if(busy)return;setBusy(true);clear();
    try{
      await api(url,method,body);setNotice("عملیات ثبت شد.");setReplaceId("");setReason("");
      try{setData(await api<Overview>(overviewUrl));}catch(e){setError("عملیات ثبت شد، اما دریافت اطلاعات جدید ناموفق بود: "+message(e));}
    }catch(e){setError(message(e));}finally{setBusy(false);}
  }
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <div className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50] flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-bold leading-tight [overflow-wrap:anywhere]">تخصیص هوشمند اپراتور و دستگاه</h1><p className="mt-1 text-sm opacity-75">مدیریت صلاحیت عملیات، ظرفیت هم‌زمان و تخصیص در جلسه شیفت با رعایت ظرفیت نسخه مصوب APS</p></div><div className="flex gap-2 min-w-0 flex-wrap"><Link href="/production/shifts" className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30"><ArrowRight size={16}/> شیفت‌ها</Link><button type="button" disabled={busy} onClick={()=>void refresh()} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30"><RefreshCw size={16}/> به‌روزرسانی</button></div></div>
    {error&&<p role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-red-200">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-500 p-3 text-sm text-emerald-200">{notice}</p>}
    {!data&&!error&&<p>در حال دریافت اطلاعات…</p>}
    <section className={panel}><h2 className="mb-3 font-bold leading-7 [overflow-wrap:anywhere]">انتخاب جلسه، دستگاه و عملیات</h2>
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-3 min-w-0">
        <label className="text-sm min-w-0 max-w-full">جلسه شیفت<select className={field} value={sessionId} onChange={e=>{setSessionId(e.target.value);setRoutingStepId("");setReplaceId("");clear();}}><option value="">انتخاب جلسه</option>{data?.sessions.map(s=><option key={s.id} value={s.id}>{s.workOrder.orderNumber} | {s.workShift.name} | {s.workDate}</option>)}</select></label>
        <label className="text-sm min-w-0 max-w-full">دستگاه<select className={field} value={machineId} onChange={e=>{setMachineId(e.target.value);setRoutingStepId("");setReplaceId("");clear();}}><option value="">انتخاب دستگاه</option>{data?.machines.map(m=><option key={m.id} value={m.id}>{m.code} — {m.name} ({m.status}){m.managedAssignments?" • هوشمند":""}</option>)}</select></label>
        <label className="text-sm min-w-0 max-w-full">مرحله نسخه مسیر سفارش<select className={field} value={routingStepId} onChange={e=>{setRoutingStepId(e.target.value);setReplaceId("");clear();}}><option value="">انتخاب عملیات</option>{steps.filter(s=>!s.workCenterCode||s.workCenterCode===machine?.workCenterCode).map(s=><option key={s.id} value={s.id}>{s.sequence} — {s.operationName}</option>)}</select></label>
      </fieldset>
      <p className="mt-3 text-xs opacity-75">دستگاه‌های قدیمی تا زمان تعریف نخستین صلاحیت، با روش قبلی کار می‌کنند. در تعطیلات فقط شیفت استثنایی الزامی مصوب منابع انسانی ظرفیت ایجاد می‌کند. برنامه آینده بدون حضور ثبت می‌شود؛ برای جلسه جاری تردد معتبر لازم است. تداخل بازه جلسه با ظرفیت مصوب و تغییر تخصیص مرجع نسخه فعال در سرور بررسی می‌شود.</p>
    </section>
    {canApprove&&<section className={panel}><h2 className="mb-3 flex items-center gap-2 font-bold leading-7 [overflow-wrap:anywhere]"><ShieldCheck size={19}/> تنظیم صلاحیت و ظرفیت (مجوز تصویب)</h2>
      <fieldset disabled={busy} className="grid gap-3 md:grid-cols-3 min-w-0">
        <label className="text-sm min-w-0 max-w-full">اپراتور<select className={field} value={operatorUserId} onChange={e=>{setOperatorUserId(e.target.value);clear();}}><option value="">انتخاب اپراتور</option>{data?.employees.map(p=><option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label>
        <label className="text-sm min-w-0 max-w-full">حداکثر دستگاه هم‌زمان<input className={field} type="number" min={1} max={8} step={1} value={maxMachines} onChange={e=>setMaxMachines(e.target.value)}/></label>
        <label className="text-sm min-w-0 max-w-full">علت تغییر<input className={field} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      </fieldset><div className="mt-3 flex flex-wrap gap-2 min-w-0">
        <button type="button" className={button} disabled={busy||!valid||!operatorUserId||!reason.trim()} onClick={()=>void write("PATCH",{action:"QUALIFICATION",machineId,routingStepId,operatorUserId,enabled:true,reason})}>تأیید صلاحیت</button>
        <button type="button" className="rounded-xl border px-4 py-2 text-sm disabled:opacity-50 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" disabled={busy||!valid||!operatorUserId||!reason.trim()} onClick={()=>void write("PATCH",{action:"QUALIFICATION",machineId,routingStepId,operatorUserId,enabled:false,reason})}>لغو صلاحیت</button>
        <button type="button" className={button} disabled={busy||!operatorUserId||!reason.trim()||!Number.isInteger(Number(maxMachines))||Number(maxMachines)<1||Number(maxMachines)>8} onClick={()=>void write("PATCH",{action:"CAPACITY",operatorUserId,maxMachines:Number(maxMachines),reason})}>ثبت ظرفیت</button>
      </div><p className="mt-3 text-xs opacity-75">ظرفیت پیش‌فرض یک دستگاه است. افزایش ظرفیت صرفاً در یک جلسه مجاز است؛ صلاحیت به نسخه دقیق عملیات وابسته است. تأیید صلاحیت یا ظرفیت خود مجاز نیست.</p>
    </section>}
    <section className={panel}><div className="flex flex-wrap items-center justify-between gap-3 min-w-0"><h2 className="flex items-center gap-2 font-bold leading-7 [overflow-wrap:anywhere]"><Users size={19}/> اپراتورهای دارای صلاحیت</h2><button type="button" className={button} disabled={busy||!valid} onClick={()=>void inspect()}>استعلام و پیشنهاد</button></div>
      {preview&&<><p className="mt-3 text-sm">{preview.managed?"دستگاه تحت تخصیص هوشمند است.":"برای فعال‌سازی، نخست صلاحیت تعریف کنید."}</p><div className="mt-3 space-y-2 min-w-0">{preview.candidates.map(p=><div key={p.operatorUserId} className="rounded-xl border p-3 text-sm border-[var(--prd-border)] min-w-0"><div className="flex flex-wrap items-center justify-between gap-2 min-w-0"><strong>{p.fullName}</strong><span>{p.eligible?"واجد شرایط":"غیرمجاز"} | {p.usedMachines}/{p.maxMachines} دستگاه{p.operatorUserId===preview.recommendedOperatorUserId?" • پیشنهاد اول":""}</span></div><p className="mt-1 text-xs opacity-75">{p.exceptionalShiftId&&<span className="block">شیفت استثنایی الزامی مصوب منابع انسانی</span>}{p.live?(p.present?"تردد معتبر باز":"حضور احراز نشده"):"حضور فعلی برای برنامه آینده بررسی نمی‌شود"}</p>{p.reasons.length>0&&<p className="mt-1 text-xs text-red-600 group-data-[theme=dark]/theme:text-red-300">{p.reasons.join(" • ")}</p>}</div>)}{!preview.candidates.length&&<p className="text-sm opacity-75">صلاحیت فعالی برای این عملیات ثبت نشده است.</p>}</div></>}
      {canManage&&<div className="mt-4 space-y-3 min-w-0"><label className="block text-sm min-w-0 max-w-full">انتخاب دستی اپراتور<select className={field} disabled={busy} value={operatorUserId} onChange={e=>setOperatorUserId(e.target.value)}><option value="">انتخاب اپراتور</option>{data?.employees.map(p=><option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label><div className="flex flex-wrap gap-2 min-w-0"><button className={button} type="button" disabled={busy||!valid||!machine?.managedAssignments||!operatorUserId} onClick={()=>void write("POST",{...key,mode:"MANUAL",operatorUserId})}>تخصیص دستی</button><button className={button} type="button" disabled={busy||!valid||!preview?.recommendedOperatorUserId} onClick={()=>void write("POST",{...key,mode:"SUGGESTED",operatorUserId:preview?.recommendedOperatorUserId})}>ثبت پیشنهاد اول</button><button className={button} type="button" disabled={busy||!valid||!machine?.managedAssignments} onClick={()=>void write("POST",{...key,mode:"AUTO"})}>انتخاب و ثبت خودکار</button></div><p className="text-xs opacity-75">ثبت خودکار یک دستگاه در همین جلسه را تخصیص می‌دهد. پیشنهاد مجدداً در تراکنش کنترل می‌شود و تضمین رزرو نیست.</p></div>}
    </section>
    <section className={panel}><h2 className="mb-3 font-bold leading-7 [overflow-wrap:anywhere]">تخصیص‌های جلسه انتخابی</h2>{session?.assignments.map(a=><div key={a.id} className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm border-[var(--prd-border)] min-w-0"><span>{a.machine.name} — {a.operator.fullName} ({a.allocationMode})</span>{canManage&&a.routingStepId&&<button type="button" disabled={busy} className="rounded-lg border px-3 py-1 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" onClick={()=>{setMachineId(a.machineId);setRoutingStepId(a.routingStepId??"");setReplaceId(a.id);setOperatorUserId("");setReason("");clear();}}>تغییر اپراتور</button>}</div>)}
      {canManage&&current&&<div className="mt-4 space-y-3 rounded-xl border p-3 border-[var(--prd-border)] min-w-0"><p className="font-bold">تغییر اپراتور: {current.operator.fullName}</p><label className="block text-sm min-w-0 max-w-full">اپراتور جایگزین<select className={field} disabled={busy} value={operatorUserId} onChange={e=>setOperatorUserId(e.target.value)}><option value="">انتخاب جایگزین</option>{data?.employees.filter(p=>p.id!==current.operatorUserId).map(p=><option key={p.id} value={p.id}>{p.fullName}</option>)}</select></label><label className="block text-sm min-w-0 max-w-full">علت تغییر<input className={field} disabled={busy} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label><button className={button} type="button" disabled={busy||!valid||!operatorUserId||operatorUserId===current.operatorUserId||!reason.trim()} onClick={()=>void write("POST",{...key,mode:"MANUAL",operatorUserId,replaceAssignmentId:current.id,expectedOperatorUserId:current.operatorUserId,reason})}>ثبت تغییر با تاریخچه</button><p className="text-xs opacity-75">فقط تخصیص بدون سابقه تحویل پک و توقف قابل تغییر است.</p></div>}
    </section>
  </main>;
}
