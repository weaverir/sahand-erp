"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, Gauge, RefreshCw } from "lucide-react";

type Balance = {stockBalanceId:string;itemId:string;batchId:string;bookQuantity:string;certifiedQuantity:string|null;hasOpenMeasurement:boolean;unit:string;itemName:string;sku:string;batchNumber:string;locationName:string};
type Measurement = {id:string;stockBalanceId:string;status:"PENDING"|"APPROVED"|"REJECTED";measuredQuantity:string;verifiedRemaining:string|null;unverifiedBookQuantity:string|null;method:string;instrumentCode:string;evidenceReference:string;notes:string|null;measuredByUserId:string;reviewedByUserId:string|null;reviewNote:string|null;createdAt:string;unit:string;itemName:string;sku:string;batchNumber:string};
type Result={balances:Balance[];measurements:Measurement[]};
const panel="rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/90";
const field="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#222945] group-data-[theme=dark]/theme:text-white";
const label="mb-1 block text-xs font-semibold text-slate-600 group-data-[theme=dark]/theme:text-slate-300";
async function api<T>(path:string,options?:RequestInit):Promise<T>{
  const res=await fetch(path,{credentials:"same-origin",cache:"no-store",...options});
  const json=await res.json() as {success:boolean;data:T;error?:string};
  if(!res.ok||!json.success)throw new Error(json.error||`خطای درخواست (${res.status})`);
  return json.data;
}
export default function StockMeasurementsClient({canCreate,canApprove}:{canCreate:boolean;canApprove:boolean}){
  const [data,setData]=useState<Result>({balances:[],measurements:[]});
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");const [message,setMessage]=useState("");const [query,setQuery]=useState("");
  const [selectedBalanceId,setSelectedBalanceId]=useState("");const [quantity,setQuantity]=useState("");
  const [method,setMethod]=useState("LENGTH_COUNTER");const [instrumentCode,setInstrumentCode]=useState("");const [evidenceReference,setEvidenceReference]=useState("");const [notes,setNotes]=useState("");
  const [selectedMeasurementId,setSelectedMeasurementId]=useState("");const [decision,setDecision]=useState<"APPROVED"|"REJECTED">("APPROVED");const [reviewNote,setReviewNote]=useState("");
  const reload=useCallback(async()=>{
    const response=await api<Result>("/api/warehouse/measurements");setData(response);
  },[]);
  useEffect(()=>{let cancelled=false;
    void api<Result>("/api/warehouse/measurements").then(response=>{if(!cancelled)setData(response);})
      .catch(reason=>{if(!cancelled)setError(reason instanceof Error?reason.message:"دریافت اطلاعات ناموفق بود.");})
      .finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};
  },[]);
  const activeBalances=useMemo(()=>data.balances.filter(row=>!row.hasOpenMeasurement),[data.balances]);
  const shown=useMemo(()=>data.measurements.filter(row=>`${row.itemName} ${row.sku} ${row.batchNumber} ${row.evidenceReference}`.toLowerCase().includes(query.toLowerCase())),[data.measurements,query]);
  const pending=data.measurements.filter(m=>m.status==="PENDING").length;
  async function submit(event:FormEvent){event.preventDefault();if(!canCreate||busy||!selectedBalanceId)return;
    if(!window.confirm("سند اندازه‌گیری واقعی ثبت شود؟ این عملیات هنوز موجودی قطعی یا قابل تخصیص ایجاد نمی‌کند."))return;
    setBusy(true);setError("");setMessage("");
    try{
      await api("/api/warehouse/measurements",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({stockBalanceId:selectedBalanceId,measuredQuantity:quantity,method,instrumentCode,evidenceReference,notes})});
      setSelectedBalanceId("");setQuantity("");setEvidenceReference("");setNotes("");setMessage("درخواست اندازه‌گیری ثبت شد؛ در انتظار تأیید نفر دوم است.");
      try{await reload();}catch{setMessage("سند ثبت شد، اما تازه‌سازی فهرست ناموفق بود؛ از دکمه به‌روزرسانی استفاده کنید.");}
    }catch(reason){setError(reason instanceof Error?reason.message:"ثبت ناموفق بود.");}finally{setBusy(false);}
  }
  async function review(event:FormEvent){event.preventDefault();if(!canApprove||busy||!selectedMeasurementId||reviewNote.trim().length<8)return;
    if(!window.confirm(decision==="APPROVED"?"مقدار اندازه‌گیری‌شده با امضای نفر دوم تأیید شود؟ این تصمیم قابل برگشت مستقیم نیست.":"سند اندازه‌گیری رد شود؟"))return;
    setBusy(true);setError("");setMessage("");
    try{
      await api(`/api/warehouse/measurements/${encodeURIComponent(selectedMeasurementId)}/decision`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({decision,note:reviewNote})});
      setSelectedMeasurementId("");setReviewNote("");setMessage(decision==="APPROVED"?"تأیید اندازه‌گیری ثبت شد؛ تخصیص منوط به سایر کنترل‌های انبار است.":"سند اندازه‌گیری رد شد؛ مقدار این سند تأیید نشده است.");
      try{await reload();}catch{setMessage("تصمیم ثبت شد؛ تازه‌سازی فهرست ناموفق بود. عملیات را دوباره انجام ندهید.");}
    }catch(reason){setError(reason instanceof Error?reason.message:"تعیین تکلیف ناموفق بود.");}finally{setBusy(false);}
  }
  return <main dir="rtl" className="mx-auto max-w-6xl space-y-5 px-3 py-6 text-slate-900 group-data-[theme=dark]/theme:text-white sm:px-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><Link className="mb-2 inline-flex items-center gap-1 text-xs text-blue-600" href="/warehouse"><ArrowRight size={14}/> انبار</Link><h1 className="flex items-center gap-2 text-2xl font-extrabold"><Gauge size={26}/> اندازه‌گیری واقعی رول و مواد وزنی</h1><p className="mt-2 text-sm text-slate-500">ثبت شاهد اندازه‌گیری، تأیید مستقل و موجودی قابل تخصیص به کیت‌های ۱۰۰تایی</p></div>
      <button type="button" disabled={busy||loading} className="inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm disabled:opacity-50" onClick={()=>void reload().catch(e=>setError(e instanceof Error?e.message:"خطا"))}><RefreshCw size={15}/> به‌روزرسانی</button></header>
    <div className="rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-xs leading-6 text-amber-900 group-data-[theme=dark]/theme:bg-amber-500/10 group-data-[theme=dark]/theme:text-amber-200">ثبت اندازه‌گیری با تأیید کیفیت متفاوت است. سقف مقدار قابل اتکا، کوچک‌ترِ مقدار اندازه‌گیری‌شده و مانده دفتری است؛ امکان تخصیص همچنان به کیفیت، رزروها و شرایط دیگر وابسته است. اختلاف بدون سند اصلاح موجودی وارد دفتر نمی‌شود. هر بچ/رول باید جداگانه قابل شناسایی باشد؛ اسناد قدیمی و رزروهای فعال بازنویسی نمی‌شوند.</div>
    {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}{message&&<p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
    <div className="grid gap-3 sm:grid-cols-3"><section className={panel}><p className="text-xs text-slate-500">مانده‌های نامزد اندازه‌گیری</p><strong className="text-2xl">{data.balances.length}</strong></section><section className={panel}><p className="text-xs text-slate-500">در انتظار بازبینی</p><strong className="text-2xl">{pending}</strong></section><section className={panel}><p className="text-xs text-slate-500">اندازه‌گیری‌های تأییدشده در فهرست</p><strong className="text-2xl">{data.measurements.filter(m=>m.status==="APPROVED").length}</strong></section></div>
    {canCreate&&<details className={panel}><summary className="mb-4 min-h-11 cursor-pointer font-bold">ثبت اندازه‌گیری واقعی</summary><form onSubmit={e=>void submit(e)} className="grid gap-3 md:grid-cols-2">
      <label><span className={label}>بچ / رول در محل انبار</span><select required className={field} value={selectedBalanceId} onChange={e=>setSelectedBalanceId(e.target.value)}><option value="">انتخاب مانده</option>{activeBalances.map(b=><option key={b.stockBalanceId} value={b.stockBalanceId}>{b.itemName} ({b.sku}) / {b.batchNumber} / {b.locationName} / دفتر: {b.bookQuantity} {b.unit}</option>)}</select></label>
      <label><span className={label}>مقدار اندازه‌گیری‌شده (با واحد خود کالا)</span><input required className={field} value={quantity} onChange={e=>setQuantity(e.target.value)} placeholder="مثلاً 97.2500" dir="ltr" inputMode="decimal"/></label>
      <label><span className={label}>روش اندازه‌گیری</span><select className={field} value={method} onChange={e=>setMethod(e.target.value)}><option value="LENGTH_COUNTER">مترشمار</option><option value="SCALE">ترازو</option><option value="FLOW_METER">حجم‌سنج</option><option value="MANUAL_VERIFIED">اندازه‌گیری دستی با مدرک</option></select></label>
      <label><span className={label}>کد ابزار اندازه‌گیری</span><input required className={field} value={instrumentCode} onChange={e=>setInstrumentCode(e.target.value)} placeholder="مثلاً MTR-001" maxLength={64}/></label>
      <label><span className={label}>مرجع سند یا تصویر اندازه‌گیری</span><input required className={field} value={evidenceReference} onChange={e=>setEvidenceReference(e.target.value)} placeholder="کد سند/شماره فایل بایگانی" maxLength={160}/></label>
      <label><span className={label}>توضیح تکمیلی</span><input className={field} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="اختیاری" maxLength={500}/></label>
      <button type="submit" disabled={busy||!selectedBalanceId} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40">ثبت سند؛ در انتظار تأیید</button>
    </form></details>}
    <section className={panel}><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">سوابق اندازه‌گیری</h2><input className={`${field} max-w-sm`} placeholder="جست‌وجوی کالا، بچ، مرجع سند" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      {loading?<p className="text-sm text-slate-500">در حال دریافت اطلاعات…</p>:shown.length===0?<p className="text-sm text-slate-500">سند ثبت‌شده‌ای با این فیلتر یافت نشد.</p>:<div className="space-y-3">{shown.map(row=><article key={row.id} className="rounded-xl border p-4 text-sm group-data-[theme=dark]/theme:border-white/10"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{row.itemName} ({row.sku}) — بچ {row.batchNumber}</strong><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-800">{row.status==="PENDING"?"در انتظار تأیید":row.status==="APPROVED"?"تأییدشده":"ردشده"}</span></div>
          <p className="mt-2 text-xs text-slate-500">اندازه‌گیری: {row.measuredQuantity} {row.unit} · باقی‌مانده قابل اتکا: {row.verifiedRemaining??"—"} · اختلاف دفتری: {row.unverifiedBookQuantity??"—"}</p>
          <p className="mt-1 text-xs text-slate-500">مدرک: {row.evidenceReference} · ابزار: {row.instrumentCode} · ثبت‌کننده: {row.measuredByUserId}</p>
          {row.status==="PENDING"&&canApprove&&<button type="button" disabled={busy} onClick={()=>{setSelectedMeasurementId(row.id);setReviewNote("");setDecision("APPROVED");}} className="mt-2 inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs"><ClipboardCheck size={14}/> بررسی و تصمیم</button>}
        </article>)}</div>}
    </section>
    {canApprove&&selectedMeasurementId&&<section className={panel}><h2 className="mb-3 font-bold">تأیید مستقل سند اندازه‌گیری</h2>{data.measurements.filter(m=>m.id===selectedMeasurementId).map(m=><div key={m.id} className="mb-3 rounded-xl border p-3 text-sm [overflow-wrap:anywhere]"><strong>{m.itemName} ({m.sku}) / {m.batchNumber}</strong><p>مقدار اعلام‌شده: {m.measuredQuantity} {m.unit}</p><p>مدرک: {m.evidenceReference} | ابزار: {m.instrumentCode}</p></div>)}<form onSubmit={e=>void review(e)} className="space-y-3"><select value={decision} onChange={e=>setDecision(e.target.value as "APPROVED"|"REJECTED")} className={`${field} max-w-xs`}><option value="APPROVED">تأیید مقدار واقعی</option><option value="REJECTED">رد سند اندازه‌گیری</option></select><textarea className={field} required minLength={8} maxLength={500} value={reviewNote} onChange={e=>setReviewNote(e.target.value)} placeholder="توضیح کنترل فیزیکی و علت تصمیم"/><div className="flex gap-2"><button type="submit" disabled={busy||reviewNote.trim().length<8} className="rounded-xl bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-40">ثبت تصمیم</button><button type="button" onClick={()=>setSelectedMeasurementId("")} className="rounded-xl border px-4 py-2 text-sm">انصراف</button></div></form></section>}
  </main>;
}
