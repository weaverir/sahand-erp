"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, RefreshCcw, ScanLine } from "lucide-react";

type ReturnLine={id:string;kitLineId:string;quantity:string;receivedBatchId:string|null;kitLine:{item:{sku:string;name:string;baseUnit:string};batch:{batchNumber:string}}};
type ReturnRow={id:string;qrCode:string|null;status:string;revision:number;requestedAt:string;requestNote:string;reviewNote:string|null;requestedByUserId:string;destinationLocation:{name:string;warehouse:{name:string}};kit:{sequence:number;workOrder:{orderNumber:string}};lines:ReturnLine[]};
type Overview={requests:ReturnRow[];page:number;totalPages:number;total:number};
type Envelope<T>={success:boolean;data:T;error?:string};
const panel="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]";
const field="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 group-data-[theme=dark]/theme:border-white/20 group-data-[theme=dark]/theme:bg-[#242c47] group-data-[theme=dark]/theme:text-white";
async function api<T>(url:string,method="GET",body?:unknown):Promise<T>{const res=await fetch(url,{method,cache:"no-store",credentials:"same-origin",headers:body===undefined?undefined:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});const content=await res.json() as Envelope<T>;if(!res.ok||!content.success)throw new Error(content.error??"عملیات ناموفق بود.");return content.data;}
function extractCode(value:string):string{
  if(/^RET-[0-9a-f-]{36}$/i.test(value.trim()))return value.trim();
  try{const url=new URL(value);if(url.pathname==="/warehouse/production-returns")return url.searchParams.get("qr")??"";}catch{}
  return value.trim();
}
const statuses:Record<string,string>={REQUESTED:"منتظر شمارش فیزیکی",RECEIVED:"دریافت‌شده در قرنطینه",REJECTED:"برگشت رد شده"};
export default function WarehouseReturnsClient({canReceive}:{canReceive:boolean}){
  const [data,setData]=useState<Overview|null>(null);const [page,setPage]=useState(1);
  const [selectedId,setSelectedId]=useState("");const [qrValue,setQrValue]=useState("");const [scanFilter,setScanFilter]=useState("");const [note,setNote]=useState("");
  const [observed,setObserved]=useState<Record<string,string>>({});const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");const [notice,setNotice]=useState("");
  const url=`/api/warehouse/production-returns?page=${page}${scanFilter?`&qr=${encodeURIComponent(scanFilter)}`:""}`;
  const reload=useCallback(async()=>{const out=await api<Overview>(url);setData(out);if(scanFilter&&out.requests[0]){const row=out.requests[0];setSelectedId(row.id);setObserved(Object.fromEntries(row.lines.map(l=>[l.kitLineId,""])));}},[url,scanFilter]);
  useEffect(()=>{let cancelled=false;const q=new URLSearchParams(window.location.search).get("qr");if(q){void Promise.resolve().then(()=>{if(!cancelled){setQrValue(q);setScanFilter(q);}});}return()=>{cancelled=true;};},[]);
  useEffect(()=>{let active=true;void api<Overview>(url).then(out=>{if(active){setData(out);if(scanFilter&&out.requests[0]){const row=out.requests[0];setSelectedId(row.id);setObserved(Object.fromEntries(row.lines.map(l=>[l.kitLineId,""])));}}}).catch(e=>{if(active){setData(null);setSelectedId("");setError(e instanceof Error?e.message:"خطا در دریافت برگشت‌ها.");}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[url,scanFilter]);
  const selected=useMemo(()=>data?.requests.find(r=>r.id===selectedId)??null,[data,selectedId]);
  const exactQr=extractCode(qrValue);
  function choose(row:ReturnRow){setSelectedId(row.id);setNote("");setObserved(Object.fromEntries(row.lines.map(l=>[l.kitLineId,""])));setError("");setNotice("");}
  async function decide(decision:"RECEIVED"|"REJECTED"){
    if(!selected||!canReceive||busy||loading||note.trim().length<8)return;
    if(exactQr!==selected.qrCode){setError("ابتدا QR فیزیکی همین سند را اسکن کن؛ کد واردشده با درخواست انتخاب‌شده برابر نیست.");return;}
    if(selected.lines.some(l=>!observed[l.kitLineId]?.trim())){setError("شمارش مشاهده‌شده همه ردیف‌ها، حتی موارد صفر، الزامی است.");return;}
    if(!window.confirm(decision==="RECEIVED"?"با تأیید دریافت، مواد در بچ جدید و فقط در قرنطینه ثبت می‌شوند. آیا همه بسته‌ها را شخصاً شمارش کرده‌ای؟":"درخواست برگشت رد شود؟ برای اصلاح، مسئول شیفت باید درخواست تازه صادر کند."))return;
    setBusy(true);setError("");setNotice("");
    try{
      await api(`/api/warehouse/production-returns/${encodeURIComponent(selected.id)}/decision`,"POST",{decision,qrCode:exactQr,note,
        lines:selected.lines.map(l=>({kitLineId:l.kitLineId,quantity:observed[l.kitLineId]}))});
      setNotice(decision==="RECEIVED"?"برگشت ثبت شد؛ مواد در بچ‌های جدید قرنطینه‌اند و هنوز قابل تخصیص به تولید نیستند.":"سند رد شد؛ قبل از ثبت دوباره موجودی و گزارش مصرف بررسی شود.");
      setSelectedId("");setNote("");setObserved({});setQrValue("");setScanFilter("");
      try{await reload();}catch{setNotice("تصمیم ذخیره شده اما تازه‌سازی فهرست ناموفق بود؛ عملیات را دوباره تکرار نکن.");}
    }catch(e){setError(e instanceof Error?e.message:"ثبت انجام نشد؛ ابتدا وضعیت سند را بررسی کن.");}
    finally{setBusy(false);}
  }
  return <main dir="rtl" className="space-y-5 pb-12">
    <header className={panel}><Link href="/warehouse" className="inline-flex items-center gap-1 text-xs text-blue-600"><ArrowRight size={15}/> انبار</Link><h1 className="mt-3 flex items-center gap-2 text-xl font-black"><ScanLine size={24}/> دریافت QRدار مانده مواد از تولید</h1>
    <p className="mt-2 text-sm leading-7 text-slate-500">انباردار با حساب خودش QR درخواست را اسکن و تمام ردیف‌ها را شمارش می‌کند. دریافت موفق، یک بچ جدید در قرنطینه می‌سازد؛ بچ اولیه و موجودی آزاد قبلی دست‌نخورده می‌مانند. مغایرت باید رد و بررسی شود.</p>
    <button className="mt-3 inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs" disabled={busy||loading} onClick={()=>void reload().catch(e=>setError(e instanceof Error?e.message:"خطا"))}><RefreshCcw size={14}/> تازه‌سازی</button></header>
    {error&&<p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700">{error}</p>}{notice&&<p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <div className="grid gap-5 lg:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
      <section className={panel}><h2 className="mb-3 font-bold">اسناد برگشت تولید</h2>
        <label className="block text-xs">جست‌وجوی QR اسکن‌شده<input className={`${field} mt-1`} dir="ltr" value={qrValue} onChange={e=>setQrValue(e.target.value)} placeholder="RET-... یا لینک QR"/></label>
        <div className="my-3 flex flex-wrap gap-2"><button type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-xs text-white disabled:opacity-40" disabled={busy||loading||!exactQr} onClick={()=>{if(scanFilter!==exactQr||page!==1){setLoading(true);setScanFilter(exactQr);setPage(1);setSelectedId("");}else if(data?.requests[0])choose(data.requests[0]);}}>یافتن سند با QR</button><button type="button" className="rounded-lg border px-3 py-2 text-xs" disabled={busy} onClick={()=>{if(scanFilter||page!==1)setLoading(true);setScanFilter("");setSelectedId("");setQrValue("");setPage(1);}}>نمایش همه اسناد</button></div>
        <div className="max-h-[650px] space-y-2 overflow-auto">{data?.requests.map(r=><button key={r.id} type="button" disabled={busy||loading} aria-pressed={selectedId===r.id} onClick={()=>choose(r)} className={`w-full rounded-xl border p-3 text-right text-sm ${selectedId===r.id?"border-blue-500 bg-blue-50 text-slate-900":"hover:border-blue-300"}`}><strong>{r.kit.workOrder.orderNumber} · کیت {r.kit.sequence}</strong><p className="mt-1 text-xs">{statuses[r.status]??r.status} · نسخه {r.revision}</p><p className="mt-2 text-xs text-slate-500">{r.destinationLocation.warehouse.name} / {r.destinationLocation.name}</p></button>)}{data&&!data.requests.length&&<p className="text-sm text-slate-500">سندی وجود ندارد.</p>}</div><div className="mt-4 flex justify-between text-xs"><button disabled={page===1||busy||loading} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={()=>{setLoading(true);setPage(p=>p-1);setSelectedId("");}}>قبلی</button><span>صفحه {page} از {data?.totalPages??1}</span><button disabled={busy||loading||page>=(data?.totalPages??1)} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={()=>{setLoading(true);setPage(p=>p+1);setSelectedId("");}}>بعدی</button></div></section>
      <section className={panel}>{loading?<p role="status" className="py-16 text-center text-sm opacity-75">در حال دریافت سند...</p>:!selected?<p className="py-16 text-center text-sm text-slate-500">برای شمارش و دریافت، یک سند را انتخاب کن.</p>:<>
        <h2 className="text-lg font-bold">سند {selected.kit.workOrder.orderNumber} / کیت {selected.kit.sequence}</h2><p className="mt-2 text-xs text-slate-500">درخواست: {selected.requestNote} · مقصد: {selected.destinationLocation.name}</p>
        {selected.status==="REQUESTED"&&canReceive&&<>
          <p className="rounded-lg border border-amber-500/30 p-3 text-sm">۱. تطبیق QR فیزیکی · ۲. شمارش همه ردیف‌ها · ۳. ثبت تصمیم (فقط ورود به قرنطینه)</p>
          <label className="mt-4 block text-sm font-medium">اسکن QR سند فیزیکی یا درج لینک اسکن‌شده<input className={`${field} mt-1`} dir="ltr" value={qrValue} onChange={e=>setQrValue(e.target.value)} placeholder="RET-..." autoComplete="off"/></label>
          <p className="mt-1 text-xs">{exactQr===selected.qrCode?"QR با این سند مطابقت دارد.":"برای ثبت تصمیم، QR همین بسته را اسکن کن."}</p>
          <div className="mt-4 space-y-3">{selected.lines.map(l=><article className="rounded-xl border border-slate-400/25 p-3" key={l.id}><h3 className="font-bold">{l.kitLine.item.name} ({l.kitLine.item.sku})</h3><p className="text-xs opacity-75">بچ اولیه: {l.kitLine.batch.batchNumber}</p><p className="mt-2 text-sm">مانده اظهارشده: <strong>{l.quantity} {l.kitLine.item.baseUnit}</strong></p><label className="mt-3 block text-sm">شمارش واقعی انبار ({l.kitLine.item.baseUnit})<input className={`${field} mt-1 min-h-11`} disabled={busy} dir="ltr" inputMode="decimal" placeholder="حتی صفر را وارد کن" value={observed[l.kitLineId]??""} onChange={e=>setObserved(old=>({...old,[l.kitLineId]:e.target.value}))}/></label></article>)}</div>
          <label className="mt-4 block text-sm">توضیح شمارش و تأیید فیزیکی<textarea className={`${field} mt-1`} maxLength={600} rows={3} placeholder="وضعیت بسته‌ها، مغایرت و شماره محل تحویل" value={note} onChange={e=>setNote(e.target.value)}/></label>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy||loading||note.trim().length<8||exactQr!==selected.qrCode||selected.lines.some(l=>!observed[l.kitLineId]?.trim())} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40" onClick={()=>void decide("RECEIVED")}><ClipboardCheck className="ml-1 inline" size={16}/> تأیید دریافت به قرنطینه</button><button type="button" disabled={busy||loading||note.trim().length<8||exactQr!==selected.qrCode||selected.lines.some(l=>!observed[l.kitLineId]?.trim())} className="rounded-xl border border-red-300 px-4 py-2.5 text-sm text-red-700 disabled:opacity-40" onClick={()=>void decide("REJECTED")}>رد سند و ارجاع</button></div>
        </>}
        {selected.status!=="REQUESTED"&&<div className="mt-4 rounded-xl border p-3 text-sm"><p>وضعیت: {statuses[selected.status]??selected.status}</p>{selected.reviewNote&&<p className="mt-2">شرح: {selected.reviewNote}</p>}{selected.status==="RECEIVED"&&<p className="mt-2 text-xs text-amber-700">موجودی برگشتی فقط در قرنطینه است؛ آزادسازی و اندازه‌گیری بعدی نیازمند گردش کنترل کیفیت مستقل خواهد بود.</p>}</div>}
      </>}</section>
    </div>
  </main>;
}
