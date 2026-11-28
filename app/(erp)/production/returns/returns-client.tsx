"use client";
import { productionTheme } from "@/components/production/production-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import Image from "next/image";
import { ArrowRight, ClipboardList, PackageCheck, Printer, RefreshCcw } from "lucide-react";

type CandidateLine={kitLineId:string;itemId:string;sourceBatchId:string;unit:string;allocated:string;quantity:string;sku:string;name:string;batchNumber:string};
type Candidate={kitId:string;sequence:number;orderNumber:string;lines:CandidateLine[]};
type Location={id:string;name:string;code:string;warehouse:{name:string}};
type ReturnRow={id:string;qrCode:string;status:string;revision:number;requestNote:string;reviewNote:string|null;requestedAt:string;kit:{sequence:number;workOrder:{orderNumber:string}};destinationLocation:{name:string;warehouse:{name:string}};lines:{kitLineId:string;quantity:string;kitLine:{item:{name:string;sku:string;baseUnit:string};batch:{batchNumber:string}}}[]};
type Overview={candidates:Candidate[];requests:ReturnRow[];locations:Location[];page:number;totalPages:number;total:number};
type Envelope<T>={success:boolean;data:T;error?:string};
const panel="p-5 min-w-0 rounded-2xl border border-[var(--prd-border)] bg-[var(--prd-panel)] shadow-sm";
const field="w-full min-w-0 max-w-full rounded-xl border border-[var(--prd-border)] bg-[var(--prd-soft)] px-3 py-2.5 text-sm text-[var(--prd-text)] focus-visible:outline-2 focus-visible:outline-[var(--prd-accent)] disabled:opacity-50";
const action="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40 min-h-11 max-w-full font-semibold transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 disabled:opacity-50";
async function api<T>(url:string,method="GET",body?:unknown):Promise<T>{
  const response=await fetch(url,{method,cache:"no-store",credentials:"same-origin",headers:body===undefined?undefined:{"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
  const parsed=await response.json() as Envelope<T>;
  if(!response.ok||!parsed.success)throw new Error(parsed.error??"عملیات ناموفق بود.");
  return parsed.data;
}
const statusName:Record<string,string>={REQUESTED:"منتظر شمارش و دریافت انبار",RECEIVED:"تحویل‌شده به قرنطینه انبار",REJECTED:"ردشده؛ امکان درخواست اصلاحی"};
export default function ProductionReturnsClient({canRequest}:{canRequest:boolean}){
  const [overview,setOverview]=useState<Overview|null>(null);
  const [page,setPage]=useState(1);
  const [candidateId,setCandidateId]=useState("");
  const [destinationId,setDestinationId]=useState("");
  const [note,setNote]=useState("");
  const [selectedQr,setSelectedQr]=useState("");
  const [qrImage,setQrImage]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const reload=useCallback(async()=>{
    const result=await api<Overview>(`/api/production/material-returns?page=${page}`);
    setOverview(result);
  },[page]);
  useEffect(()=>{let cancelled=false;void api<Overview>(`/api/production/material-returns?page=${page}`).then(data=>{if(!cancelled){setOverview(data);setError("");}}).catch(e=>{if(!cancelled)setError(e instanceof Error?e.message:"دریافت اطلاعات ناموفق بود.");}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[page]);
  useEffect(()=>{let cancelled=false;if(!selectedQr){return;}
    const uri=`${window.location.origin}/warehouse/production-returns?qr=${encodeURIComponent(selectedQr)}`;
    void QRCode.toDataURL(uri,{margin:2,width:260,errorCorrectionLevel:"M"}).then((src:string)=>{if(!cancelled)setQrImage(src);}).catch(()=>{if(!cancelled)setQrImage("");});
    return()=>{cancelled=true;};
  },[selectedQr]);
  const candidate=useMemo(()=>overview?.candidates.find(c=>c.kitId===candidateId)??null,[overview,candidateId]);
  async function requestReturn(){
    if(!canRequest||!candidate||!destinationId||note.trim().length<8||busy)return;
    if(!window.confirm("آیا مانده تمام مواد این کیت طبق گزارش‌های تأییدشده آماده بازگشت فیزیکی به انبار است؟ این اقدام هنوز موجودی انبار را افزایش نمی‌دهد."))return;
    setBusy(true);setError("");setNotice("");
    try{
      const result=await api<{id:string;qrCode:string}>("/api/production/material-returns","POST",{
        kitId:candidate.kitId,destinationLocationId:destinationId,note,
        lines:candidate.lines.map(l=>({kitLineId:l.kitLineId,quantity:l.quantity})),
      });
      setSelectedQr(result.qrCode);setCandidateId("");setNote("");
      setNotice("درخواست برگشت ثبت شد. QR را به همراه بسته‌های مشخص‌شده به انبار تحویل بده؛ هنوز موجودی انبار افزایش پیدا نکرده است.");
      try{await reload();}catch{setNotice("درخواست ثبت شد اما تازه‌سازی فهرست ناموفق بود؛ قبل از تلاش مجدد وضعیت را بررسی کن.");}
    }catch(e){setError(e instanceof Error?e.message:"ثبت ناموفق بود؛ وضعیت را بررسی کن.");}
    finally{setBusy(false);}
  }
  return <main dir="rtl" className={`${productionTheme} [overflow-wrap:anywhere]`}>
    <style>{`@media print {body * {visibility:hidden !important;} #return-qr-label,#return-qr-label * {visibility:visible !important;} #return-qr-label {position:absolute;top:0;right:0;left:0;width:320px;margin:auto;background:white;color:black;}}`}</style>
    <header className="min-w-0 overflow-hidden rounded-2xl bg-linear-to-br from-[#183e79] via-[#2457a0] to-[#127d86] p-5 text-white shadow-sm sm:p-6 group-data-[theme=dark]/theme:from-[#172d54] group-data-[theme=dark]/theme:via-[#233e65] group-data-[theme=dark]/theme:to-[#164b50]">
      <Link className="inline-flex items-center gap-1 text-xs text-blue-100" href="/production"><ArrowRight size={16}/> بازگشت به تولید</Link>
      <h1 className="mt-3 flex items-center gap-2 text-xl font-black leading-tight [overflow-wrap:anywhere]"><PackageCheck size={24}/> برگشت مواد باقی‌مانده به انبار</h1>
      <p className="mt-2 text-sm leading-7 text-blue-100">فقط بعد از تأیید همه ایستگاه‌های مسیر و گزارش مصرف مواد آن‌ها، مانده قطعی کیت قابل برگشت است. QR برگشت، سند تحویل فیزیکی است؛ بدون تأیید مستقل انباردار هیچ موجودی اضافه نمی‌شود.</p>
      <button className="mt-3 inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-white/10 border-white/30" disabled={busy||loading} onClick={()=>void reload().catch(e=>setError(e instanceof Error?e.message:"خطا"))}><RefreshCcw size={14}/> تازه‌سازی</button>
    </header>
    {error&&<p role="alert" className="rounded-xl border border-red-300 bg-red-50 group-data-[theme=dark]/theme:bg-red-950/40 p-3 text-sm text-red-800 group-data-[theme=dark]/theme:text-red-300">{error}</p>}
    {notice&&<p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 group-data-[theme=dark]/theme:bg-emerald-950/40 p-3 text-sm text-emerald-800 group-data-[theme=dark]/theme:text-emerald-300">{notice}</p>}
    <div className="grid gap-5 lg:grid-cols-2 min-w-0">
      <section className={panel}>
        <h2 className="mb-3 font-bold leading-7 [overflow-wrap:anywhere]">ثبت درخواست برگشت</h2>
        {!canRequest?<p className="text-sm text-amber-700 group-data-[theme=dark]/theme:text-amber-300">برای صدور برگشت، مجوز سراسری تأیید دستور تولید لازم است.</p>:<>
          <label className="block text-sm min-w-0 max-w-full">کیت تکمیل‌شده<select className={`${field} mt-1`} value={candidateId} onChange={e=>setCandidateId(e.target.value)}><option value="">انتخاب کیت</option>{overview?.candidates.map(c=><option key={c.kitId} value={c.kitId}>{c.orderNumber} / کیت {c.sequence}</option>)}</select></label>
          {candidate&&<><div className="mt-4 overflow-x-auto min-w-0 max-w-full rounded-xl"><table className="w-full min-w-[430px] text-right text-xs border-separate border-spacing-0 [&_th]:bg-[var(--prd-soft)] [&_th]:px-3 [&_th]:py-2.5 [&_td]:border-b [&_td]:border-[var(--prd-border)] [&_td]:px-3 [&_td]:py-2.5"><thead><tr className="border-b border-[var(--prd-border)]"><th className="py-2">ماده / بچ اصلی</th><th>کل تحویل</th><th>مانده تأییدشده برای برگشت</th></tr></thead><tbody>{candidate.lines.map(l=><tr className="border-b border-[var(--prd-border)]" key={l.kitLineId}><td className="py-2">{l.name} ({l.sku})<span className="block text-[var(--prd-muted)]">بچ: {l.batchNumber}</span></td><td>{l.allocated} {l.unit}</td><td className="font-bold">{l.quantity} {l.unit}</td></tr>)}</tbody></table></div>
          <label className="mt-4 block text-sm min-w-0 max-w-full">محل پذیرش انبار<select required className={`${field} mt-1`} value={destinationId} onChange={e=>setDestinationId(e.target.value)}><option value="">انتخاب محل</option>{overview?.locations.map(l=><option value={l.id} key={l.id}>{l.warehouse.name} / {l.name} ({l.code})</option>)}</select></label>
          <label className="mt-3 block text-sm min-w-0 max-w-full">توضیح و مرجع تحویل<textarea className={`${field} mt-1`} rows={3} maxLength={600} value={note} onChange={e=>setNote(e.target.value)} placeholder="شماره شیفت، محل بسته‌ها و توضیحات بسته‌بندی"/></label>
          <button className={`${action} mt-3`} type="button" disabled={busy||note.trim().length<8||!destinationId} onClick={()=>void requestReturn()}>ثبت درخواست و صدور QR برگشت</button></>}
          {!loading&&!overview?.candidates.length&&<p className="mt-3 text-sm text-[var(--prd-muted)]">فعلاً کیتی با تمام مراحل و مصرف تأییدشده و مانده قابل برگشت برای این مسئول شیفت وجود ندارد.</p>}
        </>}
      </section>
      <section className={panel}>
        <h2 className="mb-3 font-bold leading-7 [overflow-wrap:anywhere]">اسناد برگشت من</h2>
        {selectedQr&&<div id="return-qr-label" className="mb-4 rounded-xl border border-blue-300 p-3 text-center min-w-0"><p className="mb-2 text-xs font-bold">برچسب سند برگشت — ارائه به انبار</p>{qrImage&&<Image src={qrImage} alt="QR سند برگشت مواد تولید" width={208} height={208} unoptimized className="mx-auto h-52 w-52"/>}<code dir="ltr" className="block break-all text-xs">{selectedQr}</code><button onClick={()=>window.print()} className="mt-2 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]"><Printer size={15}/> چاپ صفحه</button></div>}
        {!overview?.requests.length&&<p className="text-sm text-[var(--prd-muted)]">سندی ثبت نشده است.</p>}
        <div className="max-h-[600px] space-y-3 overflow-y-auto min-w-0">{overview?.requests.map(r=><article key={r.id} className="rounded-xl border p-3 text-sm border-[var(--prd-border)] min-w-0"><div className="flex flex-wrap justify-between gap-2 min-w-0"><strong>{r.kit.workOrder.orderNumber} / کیت {r.kit.sequence}</strong><span className="text-xs">{statusName[r.status]??r.status}</span></div><p className="mt-2 text-xs text-[var(--prd-muted)]">نسخه {r.revision} · مقصد: {r.destinationLocation.warehouse.name} / {r.destinationLocation.name}</p><p className="mt-2 text-xs text-[var(--prd-muted)]">{r.lines.filter(l=>Number(l.quantity)>0).map(l=>`${l.kitLine.item.name}: ${l.quantity} ${l.kitLine.item.baseUnit}`).join("، ")}</p>{r.reviewNote&&<p className="mt-2 text-xs">نظر انبار: {r.reviewNote}</p>}<button type="button" className="mt-2 inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" onClick={()=>{setSelectedQr(r.qrCode);setQrImage("");}}><ClipboardList size={14}/> مشاهده QR</button></article>)}</div>
        <div className="mt-4 flex justify-between text-xs min-w-0"><button className="rounded-lg border px-3 py-2 disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" disabled={page===1||busy} onClick={()=>setPage(v=>v-1)}>قبلی</button><span>صفحه {page} از {overview?.totalPages??1}</span><button className="rounded-lg border px-3 py-2 disabled:opacity-40 min-h-10 max-w-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--prd-accent)] hover:bg-[var(--prd-soft)] border-[var(--prd-border)]" disabled={busy||page>=(overview?.totalPages??1)} onClick={()=>setPage(v=>v+1)}>بعدی</button></div>
      </section>
    </div>
  </main>;
}
