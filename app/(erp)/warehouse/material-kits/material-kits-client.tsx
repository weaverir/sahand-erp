"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import Image from "next/image";
import { ArrowRight, Boxes, CheckCircle2, Copy, Printer, RefreshCw, ShieldAlert, ChevronDown, Plus } from "lucide-react";

type Order={id:string;orderNumber:string;status:string;plannedQuantity:string;productProfile:{item:{sku:string;name:string;baseUnit:string}}};
type Option={id:string;name:string;code:string;warehouse:{name:string}};
type Receiver={id:string;fullName:string;username:string};
type Kit={id:string;qrCode:string;status:"WAITING_MATERIALS"|"PREPARED"|"ISSUED"|"ACCEPTED"|"CANCELLED";sequence:number;targetFinishedPieces:number;receiverUserId:string;sourceLocationId:string;createdAt:string;issuedAt:string|null;acceptedAt:string|null;workOrder:{id:string;orderNumber:string;status:string};receiver:{fullName:string;username:string};sourceLocation:{name:string;code:string;warehouse:{name:string}};lines:{id:string;itemId:string;batchId:string;quantity:string;item:{name:string;sku:string;baseUnit:string};batch:{batchNumber:string}}[]};
type Envelope<T>={success:boolean;data:T;error?:string};
const inputClass="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
const panel="min-w-0 rounded-2xl border border-slate-200 bg-white/90 p-3 sm:p-5 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/90";
const statusInfo: Record<Kit["status"], {label:string; next:string; tone:string}> = {
  WAITING_MATERIALS: {label:"کسری مواد",next:"تکمیل رزرو؛ خروج و چاپ QR هنوز مجاز نیست.",tone:"border-amber-500/30 bg-amber-500/10 text-amber-800 group-data-[theme=dark]/theme:text-amber-300"},
  PREPARED: {label:"آماده خروج",next:"چاپ QR، الصاق به پک و ثبت خروج قطعی توسط کاربر مجاز.",tone:"border-blue-500/30 bg-blue-500/10 text-blue-800 group-data-[theme=dark]/theme:text-blue-300"},
  ISSUED: {label:"منتظر دریافت",next:"مسئول شیفت با حساب خودش QR را اسکن و دریافت را تأیید کند.",tone:"border-violet-500/30 bg-violet-500/10 text-violet-800 group-data-[theme=dark]/theme:text-violet-300"},
  ACCEPTED: {label:"تحویل تأییدشده",next:"پک در اختیار تولید است؛ گردش بعدی در ایستگاه‌های تولید انجام می‌شود.",tone:"border-teal-500/30 bg-teal-500/10 text-teal-800 group-data-[theme=dark]/theme:text-teal-300"},
  CANCELLED: {label:"لغوشده",next:"این پک دیگر قابل تحویل نیست؛ سابقه آن حفظ شده است.",tone:"border-slate-400/30 bg-slate-500/10 text-slate-700 group-data-[theme=dark]/theme:text-slate-300"},
};
const statusKeys = Object.keys(statusInfo) as Kit["status"][];
async function api<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url,{...init,credentials:"same-origin",cache:"no-store"});
  const json=await response.json() as Envelope<T>;
  if(!response.ok||!json.success)throw new Error(json.error??"دریافت یا ثبت اطلاعات ناموفق بود.");
  return json.data;
}
export default function MaterialKitsClient({canPrepare,canIssue}:{canPrepare:boolean;canIssue:boolean}){
  const [orders,setOrders]=useState<Order[]>([]);
  const [locations,setLocations]=useState<Option[]>([]);
  const [receivers,setReceivers]=useState<Receiver[]>([]);
  const [kits,setKits]=useState<Kit[]>([]);
  const [orderId,setOrderId]=useState("");const [locationId,setLocationId]=useState("");const [receiverUserId,setReceiverUserId]=useState("");const [sequence,setSequence]=useState("1");
  const [selectedId,setSelectedId]=useState("");const [qrImage,setQrImage]=useState<{code:string;src:string}|null>(null);
  const [busy,setBusy]=useState(false);const [loading,setLoading]=useState(false);const [error,setError]=useState("");const [success,setSuccess]=useState("");
  const [waitingOnly,setWaitingOnly]=useState(false);const [search,setSearch]=useState("");
  const [localStatus,setLocalStatus]=useState<Kit["status"]|"ALL">("ALL");
  const kitsUrl=waitingOnly?"/api/warehouse/material-kits?status=WAITING_MATERIALS":"/api/warehouse/material-kits";
  const visibleKits=useMemo(()=>kits.filter(k=>(localStatus==="ALL"||waitingOnly||k.status===localStatus)&&`${k.workOrder.orderNumber} ${k.receiver.fullName} ${k.qrCode} ${k.sequence}`.toLowerCase().includes(search.trim().toLowerCase())),[kits,search,localStatus,waitingOnly]);
  const selected=useMemo(()=>kits.find(k=>k.id===selectedId)??null,[kits,selectedId]);
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try {
      const [result,options,workOrders]=await Promise.all([
        api<{kits:Kit[]}>(kitsUrl),
        api<{locations:Option[];receivers:Receiver[]}>("/api/warehouse/material-kits/options"),
        api<{orders:Order[]}>("/api/production/material-issue/orders"),
      ]);
      setKits(result.kits);setLocations(options.locations);setReceivers(options.receivers);setOrders(workOrders.orders);
    }catch(e){setError(e instanceof Error?e.message:"دریافت اطلاعات ناموفق بود.");}finally{setLoading(false);}
  },[kitsUrl]);
  useEffect(()=>{void Promise.resolve().then(load);},[load]);
  useEffect(()=>{
    if(!selected){return;}
    let cancelled=false;
    const link=`${window.location.origin}/warehouse/material-kits/scan?code=${encodeURIComponent(selected.qrCode)}`;
    void QRCode.toDataURL(link,{margin:2,errorCorrectionLevel:"M",width:260}).then(src=>{if(!cancelled)setQrImage({code:selected.qrCode,src});}).catch(()=>{if(!cancelled)setQrImage(null);});
    return()=>{cancelled=true;};
  },[selected]);
  async function mutate(url:string,body?:object){
    setBusy(true);setError("");setSuccess("");
    try{
      const result=await api<{id?:string;status?:string}>(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body??{})});
      if(url==="/api/warehouse/material-kits"&&result.id)setSelectedId(result.id);
      setSuccess(result.status==="WAITING_MATERIALS"?"مواد جدید رزرو شد؛ کیت همچنان در انتظار تکمیل است.":url.endsWith("/top-up")?"تمام مواد کیت رزرو شد. برای صدور، فیلتر همه پک‌ها را انتخاب کنید.":"عملیات ثبت شد. وضعیت را در جدول و گردش‌های انبار بررسی کنید.");
      await load();
    }catch(e){setError(e instanceof Error?e.message:"ثبت ناموفق بود؛ قبل از تلاش دوباره وضعیت بسته را بررسی کنید.");}
    finally{setBusy(false);}
  }
  async function prepare(){
    if(!orderId||!receiverUserId||!locationId||!Number.isInteger(Number(sequence)))return;
    await mutate("/api/warehouse/material-kits",{workOrderId:orderId,receiverUserId,sourceLocationId:locationId,sequence:Number(sequence)});
  }
  async function prepareAll(){
    if(!orderId||!receiverUserId||!locationId||busy)return;
    setBusy(true);setError("");setSuccess("");
    try{
      const result=await api<{total:number;created:number[];already:number[];stoppedAt:number|null;error:string|null}>("/api/warehouse/material-kits/prepare-all",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workOrderId:orderId,receiverUserId,sourceLocationId:locationId}),
      });
      const label=`از ${result.total} کیت، ${result.created.length} کیت جدید رزرو و ${result.already.length} کیت قبلی شناسایی شد.`;
      if(result.error)setError(`${label} توقف در کیت ${result.stoppedAt}: ${result.error} کیت‌های قبلی باقی مانده‌اند؛ قبل از تلاش مجدد جدول را بررسی کن.`);
      else setSuccess(`${label} همه کیت‌ها آماده‌اند؛ هنوز از انبار خارج نشده‌اند.`);
      // Do not call load(): it clears the error state; refresh kits without hiding partial failures.
      const updated=await api<{kits:Kit[]}>(kitsUrl);setKits(updated.kits);
    }catch(e){setError(e instanceof Error?e.message:"آماده‌سازی گروهی انجام نشد؛ ابتدا وضعیت بسته‌ها را بررسی کنید.");}
    finally{setBusy(false);}
  }
  const date=(value:string|null)=>value?new Date(value).toLocaleString("fa-IR"):"—";
  return <main dir="rtl" className="space-y-5 pb-12">
    <header className={panel}>
      <Link href="/warehouse" className="mb-2 inline-flex items-center gap-2 text-xs text-blue-600"><ArrowRight size={15}/> انبار</Link>
      <h1 className="flex items-center gap-2 text-xl font-black sm:text-2xl"><Boxes size={24}/> پک‌های QRدار تولید</h1>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">{[["۱","آماده‌سازی و رزرو","موجودی هنوز کسر نمی‌شود."],["۲","چاپ QR و خروج قطعی","موجودی انبار کسر می‌شود."],["۳","دریافت در تولید","مسئول شیفت دریافت را تأیید می‌کند."]].map(([n,title,desc])=><div key={n} className="flex items-start gap-2 rounded-xl border border-slate-400/25 p-3"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-blue-500/10 font-bold text-blue-700 group-data-[theme=dark]/theme:text-blue-300">{n}</span><div><h2 className="text-sm font-bold">{title}</h2><p className="mt-1 text-xs opacity-75">{desc}</p></div></div>)}</div>
      <p className="mt-2 text-xs opacity-75">اسکن QR به‌تنهایی مجوز تحویل نیست. پک‌های موجود را از فهرست پایین انتخاب کنید.</p>
      <p className="mt-2 flex items-start gap-2 text-xs leading-6 text-amber-700"><ShieldAlert size={16} className="mt-1 shrink-0"/>مواد متری یا وزنی فاقد ثبت اندازه‌گیری معتبر در این مرحله قابل صدور نیستند؛ حتی اگر از کنترل کیفیت عبور کرده باشند.</p>
    </header>
    {canPrepare&&<details className={`${panel} group print:hidden`}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-base font-bold [&::-webkit-details-marker]:hidden"><Plus size={20} className="text-blue-600"/> آماده‌سازی پک جدید یا همه پک‌های سفارش <ChevronDown size={18} className="mr-auto group-open:rotate-180"/></summary>
      <p className="mb-4 mt-2 text-xs opacity-75">این فرم فقط برای رزرو مواد است. برای چاپ یا صدور پک موجود از فهرست استفاده کنید.</p>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-xs">دستور تولید آزادشده
          <select className={inputClass} value={orderId} onChange={e=>setOrderId(e.target.value)}><option value="">انتخاب دستور ساخت</option>{orders.map(o=><option key={o.id} value={o.id}>{o.orderNumber} — {o.productProfile.item.name} — {o.plannedQuantity} عدد</option>)}</select>
        </label>
        <label className="space-y-1 text-xs">شماره کیت (۱۰۰تایی؛ کیت آخر ممکن است کوچک‌تر باشد)
          <input className={inputClass} type="number" min="1" max="100" step="1" value={sequence} onChange={e=>setSequence(e.target.value)}/>
        </label>
        <label className="space-y-1 text-xs">محل برداشت از انبار
          <select className={inputClass} value={locationId} onChange={e=>setLocationId(e.target.value)}><option value="">انتخاب محل</option>{locations.map(x=><option key={x.id} value={x.id}>{x.warehouse.name} / {x.name} ({x.code})</option>)}</select>
        </label>
        <label className="space-y-1 text-xs">تحویل‌گیرنده تعیین‌شده (مسئول شیفت)
          <select className={inputClass} value={receiverUserId} onChange={e=>setReceiverUserId(e.target.value)}><option value="">انتخاب کاربر فعال تولید</option>{receivers.map(x=><option key={x.id} value={x.id}>{x.fullName} ({x.username})</option>)}</select>
        </label>
      </div>
      <p className="my-3 text-xs text-slate-500">انتخاب مسئول شیفت باید مطابق مسئولیت سازمانی واقعی انجام شود؛ فهرست فعلاً کاربران فعال دارای دسترسی تولید را نشان می‌دهد.</p>
      <button type="button" disabled={!orderId||!locationId||!receiverUserId||!sequence||busy} onClick={()=>void prepare()} className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-40">ثبت و رزرو بسته (بدون کسر موجودی)</button> <button type="button" disabled={!orderId||!locationId||!receiverUserId||busy} onClick={()=>void prepareAll()} className="mr-2 mt-2 rounded-xl border border-blue-400 px-5 py-2.5 text-sm font-bold text-blue-700 disabled:opacity-40">آماده‌سازی خودکار همه کیت‌های سفارش (۱۰۰تایی)</button><p className="mt-2 text-xs text-slate-500">تخصیص مواد و درصد ضایعات هر کیت بر اساس BOM تأییدشده و بچ‌های آزاد انجام می‌شود. در کمبود موجودی عملیات در کیت مربوط متوقف می‌شود و موارد قبلی حفظ می‌شوند؛ صدور حواله و تحویل هنوز جداگانه است.</p>
    </details>}
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-bold">بسته‌ها و وضعیت تحویل</h2><button type="button" disabled={loading||busy} onClick={()=>void load()} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"><RefreshCw size={14}/> بروزرسانی</button></div>
      {error&&<p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {success&&<p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}
      <div className="mt-3 flex flex-wrap gap-2" aria-label="فیلتر وضعیت پک">
        <button type="button" aria-pressed={!waitingOnly&&localStatus==="ALL"} disabled={busy||loading} onClick={()=>{setWaitingOnly(false);setLocalStatus("ALL");setSelectedId("");}} className={`min-h-10 rounded-lg border px-3 text-sm ${!waitingOnly&&localStatus==="ALL"?"border-blue-500 bg-blue-500/10":""}`}>همه پک‌ها</button>
        <button type="button" aria-pressed={waitingOnly} disabled={busy||loading} onClick={()=>{setWaitingOnly(true);setLocalStatus("ALL");setSelectedId("");}} className={`min-h-10 rounded-lg border px-3 text-sm ${waitingOnly?"border-amber-500 bg-amber-500/10":""}`}>کسری مواد (فیلتر سرور)</button>
        {!waitingOnly&&statusKeys.filter(k=>k!=="WAITING_MATERIALS").map(k=><button type="button" key={k} aria-pressed={localStatus===k} disabled={busy||loading} onClick={()=>{setLocalStatus(k);setSelectedId("");}} className={`min-h-10 rounded-lg border px-3 text-xs ${localStatus===k?statusInfo[k].tone:""}`}>{statusInfo[k].label}{!loading&&!error?` (${kits.filter(x=>x.status===k).length.toLocaleString("fa-IR")})`:""}</button>)}
      </div>
      <input aria-label="جست‌وجو در بسته‌های نمایش داده شده" placeholder="شماره دستور، مسئول، شماره پک یا QR" className={`${inputClass} mt-3`} value={search} onChange={e=>setSearch(e.target.value)}/>
      <p className="mt-2 text-xs opacity-70">حداکثر ۶۰ پک اخیر؛ شمارش وضعیت‌ها و جست‌وجو فقط در همین فهرست است. فیلتر کسری مواد از سرور دریافت می‌شود.</p>
      {selected&&<a href="#kit-details" className="mt-3 inline-flex min-h-11 items-center rounded-xl border border-blue-500/30 px-4 text-sm font-bold text-blue-700 group-data-[theme=dark]/theme:text-blue-300 xl:hidden">مشاهده جزئیات و QR پک انتخاب‌شده</a>}
      <div className="mt-4 max-h-[38rem] space-y-2 overflow-y-auto">{visibleKits.map(kit=><button type="button" key={kit.id} aria-pressed={selectedId===kit.id} disabled={busy||loading} onClick={()=>setSelectedId(kit.id)} className={`w-full rounded-xl border p-3 text-right transition ${selectedId===kit.id?"border-blue-500 bg-blue-50/60":"border-slate-200 hover:border-blue-300"} group-data-[theme=dark]/theme:bg-white/5`}><div className="flex flex-wrap items-center justify-between gap-2 text-sm"><strong>{kit.workOrder.orderNumber} — کیت {kit.sequence} — {kit.targetFinishedPieces} عدد</strong><span className={`rounded-lg border px-2 py-1 text-xs ${statusInfo[kit.status].tone}`}>{statusInfo[kit.status].label}</span></div><p className="mt-1 text-xs text-slate-500">تحویل‌گیرنده: {kit.receiver.fullName} — {date(kit.createdAt)}</p></button>)}{!visibleKits.length&&!loading&&!error&&<p className="text-sm text-slate-500">پکی در فهرست و فیلتر فعلی پیدا نشد.</p>}</div>
    </section>
    {selected&&<section id="kit-details" className={`${panel} space-y-4 scroll-mt-24`}>
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_200px]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold">پک {selected.sequence} — {selected.workOrder.orderNumber}</h2><span className={`rounded-lg border px-2 py-1 text-xs ${statusInfo[selected.status].tone}`}>{statusInfo[selected.status].label}</span></div>
          <p className="rounded-xl bg-blue-500/5 p-3 text-sm leading-6"><b>اقدام بعدی:</b> {statusInfo[selected.status].next}</p>
          <p className="text-sm">مبدأ: {selected.sourceLocation.warehouse.name} / {selected.sourceLocation.name}</p>
          <p className="text-sm">تحویل‌گیرنده: {selected.receiver.fullName}</p>
          <p className="text-xs text-slate-500">خروج: {date(selected.issuedAt)} | دریافت: {date(selected.acceptedAt)}</p>
          <div className="overflow-auto rounded-xl border"><table className="w-full text-right text-xs"><thead><tr className="bg-slate-100 text-slate-700"><th className="p-2">کالا</th><th className="p-2">بچ</th><th className="p-2">مقدار</th></tr></thead><tbody>{selected.lines.map(line=><tr key={line.id} className="border-t"><td className="p-2">{line.item.name} ({line.item.sku})</td><td className="p-2">{line.batch.batchNumber}</td><td className="p-2">{line.quantity} {line.item.baseUnit}</td></tr>)}</tbody></table></div>
          {selected.status==="WAITING_MATERIALS"&&<p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6">این بسته فقط رزرو اولیه دارد. تا تکمیل تمام مواد BOM، خروج انبار و تحویل مسدود است. بعد از تأیید کیفیت و اندازه‌گیری مواد جدید، تکمیل رزرو را بزنید.</p>}
          <div className="flex flex-wrap gap-2 print:hidden">
            {canPrepare&&selected.status==="WAITING_MATERIALS"&&<button type="button" disabled={busy||loading} onClick={()=>void mutate(`/api/warehouse/material-kits/${selected.id}/top-up`)} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">تکمیل رزرو از موجودی آزاد</button>}
            {canIssue&&selected.status==="PREPARED"&&<button type="button" disabled={busy} onClick={()=>void mutate(`/api/warehouse/material-kits/${selected.id}/issue`)} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">ثبت خروج قطعی از انبار</button>}
            {canPrepare&&(selected.status==="PREPARED"||selected.status==="WAITING_MATERIALS")&&<button type="button" disabled={busy} onClick={()=>void mutate(`/api/warehouse/material-kits/${selected.id}/cancel`)} className="rounded-xl border border-red-200 px-4 py-2 text-sm text-red-700 disabled:opacity-40">لغو رزرو بسته</button>}
          </div>
        </div>
        <div className="flex flex-col items-center gap-2 rounded-xl border p-3">
          {selected.status==="WAITING_MATERIALS"?<p className="text-sm text-amber-700">چاپ QR پس از تکمیل مواد فعال می‌شود.</p>:qrImage?.code===selected.qrCode?<Image unoptimized alt={`کد QR بسته ${selected.qrCode}`} src={qrImage.src} width={250} height={250} className="max-w-full"/>:<p className="text-xs">QR قابل نمایش نیست؛ وابستگی qrcode را بررسی کنید.</p>}
          <p className="break-all text-center text-[10px] font-mono">{selected.qrCode}</p>
          <p className="text-center text-xs text-slate-500">اسکن QR باید به حساب تحویل‌گیرنده وارد شود.</p>
          <div className="flex gap-2 print:hidden"><button type="button" disabled={selected.status==="WAITING_MATERIALS"||selected.status==="CANCELLED"} onClick={()=>window.print()} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-xs"><Printer size={14}/> چاپ</button><button type="button" disabled={selected.status==="WAITING_MATERIALS"||selected.status==="CANCELLED"} onClick={()=>void navigator.clipboard.writeText(selected.qrCode)} className="flex items-center gap-1 rounded-lg border px-3 py-2 text-xs"><Copy size={14}/> کپی</button></div>
        </div>
      </div>
      {selected.status==="ACCEPTED"&&<p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={17}/> مسئول شیفت دریافت این بسته را ثبت کرده است.</p>}
    </section>}
    {!selected&&<section className={`${panel} py-10 text-center text-sm opacity-75`}>برای مشاهده جزئیات و عملیات مجاز، یک بسته را انتخاب کنید.</section>}
    </div>
  </main>;
}
