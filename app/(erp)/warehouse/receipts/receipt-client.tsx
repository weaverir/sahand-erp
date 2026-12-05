"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, PackagePlus, RefreshCw, AlertTriangle } from "lucide-react";
import { filterReceipts, type ReceiptFilter } from "@/modules/warehouse/warehouse-workspace-view";
import SupplierEditor, { type SupplierRecord } from "@/components/warehouse/supplier-editor";

type Reference = {
  suppliers: {id:string;code:string;name:string}[];
  locations: {id:string;code:string;name:string;warehouse:{code:string;name:string}}[];
  items: {id:string;sku:string;name:string;baseUnit:string}[];
};
type OrderProgress = {requestId:string;itemId:string;supplierId:string;itemSku:string;itemName:string;supplierName:string;unit:string;ordered:string;posted:string;pending:string;remaining:string;free:string};
type Receipt = {
  purchaseOrderRequestId:string|null;purchaseReceiptCreatedByUserId:string|null;
  id:string;receiptNumber:string;status:string;receiptDate:string;description:string|null;
  supplier:{code:string;name:string};
  lines:{id:string;quantity:string;item:{sku:string;name:string;baseUnit:string};batch:{batchNumber:string}|null}[];
};
type FormLine = {itemId:string;batchNumber:string;quantity:string;unitCost:string};
const emptyLine=():FormLine=>({itemId:"",batchNumber:"",quantity:"",unitCost:""});
const inputClass="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 group-data-[theme=dark]/theme:border-white/15 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
const labelClass="mb-1 block text-xs font-semibold text-slate-600 group-data-[theme=dark]/theme:text-slate-200";

async function getJson<T>(url:string,options?:RequestInit):Promise<T> {
  const response=await fetch(url,{credentials:"same-origin",cache:"no-store",...options});
  const body=await response.json() as {success:boolean;data:T;error?:string};
  if(!response.ok || !body.success)throw new Error(body.error||`درخواست ناموفق بود (${response.status})`);
  return body.data;
}

export default function ReceiptClient({canCreate,canApprove,canAccessOrders,actor,initialOrderId}:{canCreate:boolean;canApprove:boolean;canAccessOrders:boolean;actor:string;initialOrderId:string}){
  const [references,setReferences]=useState<Reference|null>(null);
  const [receipts,setReceipts]=useState<Receipt[]>([]);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [supplierId,setSupplierId]=useState("");
  const [locationId,setLocationId]=useState("");
  const [receiptNumber,setReceiptNumber]=useState("");
  const [notes,setNotes]=useState("");
  const [lines,setLines]=useState<FormLine[]>([emptyLine()]);
  const [orderId,setOrderId]=useState(initialOrderId);
  const [order,setOrder]=useState<OrderProgress|null>(null);
  const [receiptQuery,setReceiptQuery]=useState("");
  const [receiptFilter,setReceiptFilter]=useState<ReceiptFilter>("ALL");
  const visibleReceipts=filterReceipts(receipts,receiptFilter,receiptQuery);
  const [selectedPost,setSelectedPost]=useState<string|null>(null);
  const load=useCallback(async()=>{
    const [ref,list]=await Promise.all([
      getJson<Reference>("/api/warehouse/receipts/reference"),
      getJson<{receipts:Receipt[]}>("/api/warehouse/receipts"),
    ]);
    setReferences(ref);setReceipts(list.receipts);
  },[]);
  useEffect(()=>{
    let cancelled=false;
    void Promise.all([
      getJson<Reference>("/api/warehouse/receipts/reference"),
      getJson<{receipts:Receipt[]}>("/api/warehouse/receipts"),
    ]).then(([ref,list])=>{
      if(!cancelled){setReferences(ref);setReceipts(list.receipts);}
    }).catch((reason:unknown)=>{if(!cancelled)setError(reason instanceof Error?reason.message:"خطا در دریافت اطلاعات.");});
    return ()=>{cancelled=true;};
  },[]);
  async function resolveOrder(){
    if(busy||!canCreate||!canAccessOrders||!orderId.trim())return;
    if(lines.some(l=>l.batchNumber||l.quantity||l.unitCost) && !window.confirm("ردیف‌های فعلی پاک شوند و کالای سفارش جایگزین شود؟"))return;
    setBusy(true);setError("");setOrder(null);
    try{
      const selected=await getJson<OrderProgress>(`/api/warehouse/purchase-orders/receipt-progress?requestId=${encodeURIComponent(orderId.trim())}`);
      if(selected.free==="0")throw new Error("سفارش مانده آزاد برای ثبت رسید جدید ندارد.");
      if(!references?.suppliers.some(s=>s.id===selected.supplierId)||!references?.items.some(i=>i.id===selected.itemId))throw new Error("اطلاعات مرجع کالا یا تأمین‌کننده در دسترس نیست.");
      setOrder(selected);setOrderId(selected.requestId);setSupplierId(selected.supplierId);setLines([{...emptyLine(),itemId:selected.itemId}]);
    }catch(reason){setError(reason instanceof Error?reason.message:"سفارش نامعتبر است.");}finally{setBusy(false);}
  }
  function unlinkOrder(){
    if(!window.confirm("ارتباط با سفارش حذف شود؟ ردیف‌ها پاک خواهند شد."))return;
    setOrderId("");setOrder(null);setSupplierId("");setLines([emptyLine()]);
  }
  async function cancel(id:string){
    if(busy)return;
    const note=window.prompt("دلیل لغو پیش‌نویس متصل به سفارش (۳ تا ۵۰۰ نویسه)");
    if(note===null)return;
    if(note.trim().length<3||note.trim().length>500){setError("دلیل لغو معتبر نیست.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      await getJson(`/api/warehouse/receipts/${encodeURIComponent(id)}/cancel`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({note})});
      setMessage("پیش‌نویس لغو شد؛ موجودی تغییر نکرد و ظرفیت سفارش آزاد شد.");
      if(order){setOrder(null);}
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:"لغو ناموفق بود.");}finally{setBusy(false);}
  }
  // Optimistic insertion uses the authoritative POST result; it does not reset the in-progress receipt form.
  function supplierCreated(supplier: SupplierRecord) {
    if (!supplier.isActive) return;
    setReferences(current => current ? {
      ...current,
      suppliers: [...current.suppliers.filter(row => row.id !== supplier.id),
        { id: supplier.id, code: supplier.code, name: supplier.name }]
        .sort((a, b) => a.name.localeCompare(b.name, "fa")),
    } : current);
    setSupplierId(supplier.id);
    setMessage(`تأمین‌کننده «${supplier.name}» ثبت و برای این رسید انتخاب شد. اطلاعات رسید حفظ شده‌اند.`);
    setError("");
  }
  const updateLine=(index:number,field:keyof FormLine,value:string)=>{
    setLines(current=>current.map((line,i)=>i===index?{...line,[field]:value}:line));
  };
  async function saveDraft(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy || !canCreate || (orderId.trim() && !order))return;
    setBusy(true);setError("");setMessage("");
    try{
      const saved=await getJson<{receiptNumber:string}>("/api/warehouse/receipts",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({receiptNumber,supplierId,destinationLocationId:locationId,description:notes,
          ...(order?{purchaseOrderRequestId:order.requestId}:{}),
          lines:lines.map(line=>({itemId:line.itemId,batchNumber:line.batchNumber,quantity:line.quantity,
            ...(line.unitCost.trim()?{unitCost:line.unitCost}:{}),
          })),
        }),
      });
      setMessage(`پیش‌نویس رسید ${saved.receiptNumber} ذخیره شد. هنوز موجودی افزایش نیافته است.`);
      setReceiptNumber("");setNotes("");setLines([emptyLine()]);
      if(order){setOrder(null);setOrderId(order.requestId);}
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:"ثبت رسید ناموفق بود.");}
    finally{setBusy(false);}
  }
  async function post(id:string){
    if(busy||!canApprove)return;
    if(!window.confirm("رسید قطعی شود؟ موجودی در وضعیت قرنطینه افزایش خواهد یافت. این عملیات قابل تکرار نیست."))return;
    setBusy(true);setError("");setMessage("");setSelectedPost(id);
    try{
      const result=await getJson<{receiptNumber:string}>(`/api/warehouse/receipts/${encodeURIComponent(id)}/post`,{method:"POST"});
      setMessage(`رسید ${result.receiptNumber} ثبت نهایی شد. کالاها تا تأیید کنترل کیفیت قرنطینه هستند.`);
      if(order)setOrder(null);
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:"تأیید رسید ناموفق بود.");}
    finally{setBusy(false);setSelectedPost(null);}
  }
  return <main className="space-y-6" dir="rtl">
    <header className="rounded-3xl border border-slate-200 bg-white/80 p-6 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <Link href="/warehouse" className="mb-3 inline-flex items-center gap-2 text-xs text-blue-600"><ArrowRight size={15}/> بازگشت به انبار</Link>
      <h1 className="flex items-center gap-2 text-xl font-black text-slate-900 group-data-[theme=dark]/theme:text-white"><PackagePlus/> رسید ورود کالا از تأمین‌کننده</h1>
      <p className="mt-2 text-sm leading-7 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">رسید ابتدا پیش‌نویس می‌شود و فقط با تأیید مجاز، موجودی قرنطینه افزایش می‌یابد. ثبت قطعی رسید به معنی تأیید کیفیت یا موجودی آزاد نیست.</p>
    </header>
    <ol aria-label="مراحل دریافت کالا" className="grid gap-2 sm:grid-cols-3">{["۱. ثبت پیش‌نویس (بدون تغییر موجودی)","۲. تأیید رسید (ورود به قرنطینه)","۳. کنترل کیفیت و در صورت نیاز اندازه‌گیری"].map(step=><li key={step} className="rounded-xl border border-slate-400/25 p-3 text-sm font-medium">{step}</li>)}</ol>
    {error&&<div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {message&&<div role="status" className="rounded-xl border border-green-300 bg-green-50 p-3 text-sm text-green-800">{message}</div>}
    <details open={!!initialOrderId} className="rounded-3xl border border-slate-200 bg-white/80 p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <summary className="cursor-pointer text-base font-bold">ثبت پیش‌نویس رسید</summary><div className="mt-4">
      {!canCreate?<p className="text-sm text-amber-700">مجوز `warehouse.goods_receipt.create` برای ثبت رسید لازم است.</p>:null}
      <form onSubmit={saveDraft} className="space-y-4">
        {canCreate&&canAccessOrders&&<div className="rounded-xl border border-slate-400/30 p-3 space-y-2">
          <p className="font-semibold text-sm">اتصال اختیاری به سفارش خرید تأییدشده</p>
          <p className="text-xs">شناسه را از <Link className="underline" href="/warehouse/purchase-orders">جزئیات سفارش خرید</Link> بردارید. رسید بدون سفارش برای گردش قبلی همچنان مجاز است.</p>
          <div className="flex flex-wrap gap-2"><input dir="ltr" aria-label="شناسه سفارش خرید" className={inputClass} maxLength={36} value={orderId} disabled={busy||!!order} onChange={e=>{setOrderId(e.target.value);setOrder(null);}} placeholder="شناسه سفارش"/><button type="button" disabled={busy||!orderId.trim()||!references} onClick={()=>void resolveOrder()} className="rounded-xl border px-3 py-2 text-xs disabled:opacity-50">بررسی و انتخاب سفارش</button>{orderId&&<button type="button" disabled={busy} onClick={unlinkOrder} className="rounded-xl border px-3 py-2 text-xs">حذف ارتباط</button>}</div>
          {order&&<div className="text-sm space-y-1"><p>{order.itemSku} — {order.itemName} / {order.supplierName}</p><p>سفارش: {order.ordered} | قطعی: {order.posted} | پیش‌نویس: {order.pending} | مانده آزاد: {order.free} {order.unit}</p><p className="text-xs">مانده سفارش براساس مقدار دفتری دریافت است؛ کنترل کیفیت و اندازه‌گیری واقعی مستقل‌اند.</p></div>}
          {!order&&orderId.trim()&&<p className="text-xs text-amber-700">ابتدا سفارش را بررسی و انتخاب کنید.</p>}
        </div>}
        <div className="grid gap-3 md:grid-cols-3">
          <label><span className={labelClass}>شماره رسید (یکتا)</span><input className={inputClass} required maxLength={64} placeholder="GR-2026-001" value={receiptNumber} onChange={e=>setReceiptNumber(e.target.value)} disabled={!canCreate||busy}/></label>
          <div><label className="block"><span className={labelClass}>تأمین‌کننده</span><select className={inputClass} required value={supplierId} onChange={e=>setSupplierId(e.target.value)} disabled={!canCreate||busy||!!order}><option value="">انتخاب تأمین‌کننده</option>{references?.suppliers.map(s=><option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}</select></label><div className="mt-2 flex flex-wrap items-center gap-2">{canCreate&&!order&&<SupplierEditor disabled={busy} onSaved={supplierCreated} label="+ تأمین‌کننده جدید"/>}{canCreate&&<Link href="/warehouse/suppliers" className="text-xs text-blue-600 hover:underline">مدیریت تأمین‌کنندگان</Link>}</div></div>
          <label><span className={labelClass}>محل دریافت کالا</span><select className={inputClass} required value={locationId} onChange={e=>setLocationId(e.target.value)} disabled={!canCreate||busy}><option value="">انتخاب محل</option>{references?.locations.map(l=><option key={l.id} value={l.id}>{l.warehouse.name} / {l.name}</option>)}</select></label>
        </div>
        {lines.map((line,i)=><div className="rounded-2xl border border-slate-200/80 p-3 group-data-[theme=dark]/theme:border-white/10" key={i}>
          <div className="mb-2 flex items-center justify-between"><span className="text-xs font-semibold">ردیف {i+1}</span>{lines.length>1&&<button type="button" className="text-xs text-red-600" disabled={busy} onClick={()=>setLines(current=>current.filter((_,index)=>index!==i))}>حذف ردیف</button>}</div>
          <div className="grid gap-3 md:grid-cols-4">
            <label><span className={labelClass}>کالا</span><select className={inputClass} value={line.itemId} required disabled={!canCreate||busy||!!order} onChange={e=>updateLine(i,"itemId",e.target.value)}><option value="">انتخاب کالا</option>{references?.items.map(item=><option key={item.id} value={item.id}>{item.sku} — {item.name} ({item.baseUnit})</option>)}</select></label>
            <label><span className={labelClass}>شناسه بچ / رول</span><input className={inputClass} value={line.batchNumber} required maxLength={64} placeholder="LOT-001" disabled={!canCreate||busy} onChange={e=>updateLine(i,"batchNumber",e.target.value)}/></label>
            <label><span className={labelClass}>مقدار به واحد پایه کالا</span><input className={inputClass} value={line.quantity} required placeholder="100" inputMode="decimal" disabled={!canCreate||busy} onChange={e=>updateLine(i,"quantity",e.target.value)}/></label>
            <label><span className={labelClass}>بهای واحد (اختیاری)</span><input className={inputClass} value={line.unitCost} placeholder="0" inputMode="decimal" disabled={!canCreate||busy} onChange={e=>updateLine(i,"unitCost",e.target.value)}/></label>
          </div>
        </div>)}
        <label className="block"><span className={labelClass}>توضیحات</span><textarea className={inputClass} rows={2} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={500} disabled={!canCreate||busy}/></label>
        <div className="flex flex-wrap gap-2"><button type="button" className="rounded-xl border border-blue-300 px-4 py-2 text-sm text-blue-700 disabled:opacity-50" onClick={()=>setLines(current=>current.length<30?[...current,{...emptyLine(),itemId:order?.itemId??""}]:current)} disabled={!canCreate||busy||lines.length>=30}>+ افزودن ردیف</button><button type="submit" className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={!canCreate||busy||!references||!!(orderId.trim()&&!order)}>{busy?"در حال ثبت...":"ثبت پیش‌نویس رسید"}</button></div>
      </form></div>
    </details>
    <section className="rounded-3xl border border-slate-200 bg-white/80 p-5 shadow-sm group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-bold text-slate-900 group-data-[theme=dark]/theme:text-white">آخرین رسیدها</h2><button type="button" className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs" onClick={()=>void load().catch(e=>setError(e instanceof Error?e.message:"بروزرسانی ناموفق بود."))}><RefreshCw size={14}/> تازه‌سازی</button></div>
      {!canApprove&&<p className="mb-3 text-xs text-amber-700">تأیید قطعی به مجوز `warehouse.goods_receipt.approve` با دامنه سراسری نیاز دارد. مدیر سیستم نیز بدون این مجوز تجاری اجازه تأیید ندارد.</p>}
      <div className="mb-4 grid gap-2 sm:grid-cols-2"><label className="text-xs font-medium">جست‌وجوی رسید، بچ یا کالا<input className={inputClass} value={receiptQuery} onChange={e=>setReceiptQuery(e.target.value)} placeholder="نام کالا یا شماره رسید"/></label><label className="text-xs font-medium">وضعیت رسید<select className={inputClass} value={receiptFilter} onChange={e=>setReceiptFilter(e.target.value as ReceiptFilter)}><option value="ALL">همه</option><option value="DRAFT">منتظر ثبت قطعی</option><option value="POSTED">ثبت قطعی</option><option value="CANCELLED">لغوشده</option></select></label></div>
      <p className="mb-3 text-xs opacity-70">{visibleReceipts.length} از {receipts.length} رسید دریافت‌شده؛ جست‌وجو در همین فهرست است.</p>
      <div className="space-y-3">{visibleReceipts.length===0?<p className="text-sm text-slate-500">رسیدی مطابق فیلتر فعلی وجود ندارد.</p>:visibleReceipts.map(receipt=><article key={receipt.id} className="rounded-xl border border-slate-200/80 p-3 group-data-[theme=dark]/theme:border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><strong className="text-sm">{receipt.receiptNumber}</strong><span className="mr-2 text-xs text-slate-500">{receipt.supplier.name} · {receipt.status==="POSTED"?"ثبت نهایی (ورود به قرنطینه)":receipt.status==="CANCELLED"?"لغوشده":"پیش‌نویس"}</span></div>{receipt.status==="DRAFT"&&<button type="button" disabled={!canApprove||busy||!!(receipt.purchaseOrderRequestId&&(!canAccessOrders||receipt.purchaseReceiptCreatedByUserId===actor))} onClick={()=>void post(receipt.id)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><ClipboardCheck size={14}/>{busy&&selectedPost===receipt.id?"در حال تأیید...":"تأیید و ثبت نهایی"}</button>}</div>
        {receipt.purchaseOrderRequestId&&<div className="mt-2 flex flex-wrap gap-2 items-center text-xs"><span>سفارش خرید: <span dir="ltr">{receipt.purchaseOrderRequestId}</span></span>{canAccessOrders&&<Link className="underline" href={`/warehouse/purchase-orders?requestId=${encodeURIComponent(receipt.purchaseOrderRequestId)}`}>جزئیات سفارش</Link>}{receipt.status==="DRAFT"&&canAccessOrders&&(canApprove||(canCreate&&receipt.purchaseReceiptCreatedByUserId===actor))&&<button type="button" disabled={busy} className="text-red-600 underline" onClick={()=>void cancel(receipt.id)}>لغو پیش‌نویس</button>}</div>}
        <ul className="mt-2 space-y-1 text-xs text-slate-600 group-data-[theme=dark]/theme:text-slate-300">{receipt.lines.map(line=><li key={line.id}>• {line.item.sku} — {line.quantity} {line.item.baseUnit} — بچ {line.batch?.batchNumber??"—"}</li>)}</ul>
      </article>)}</div>
    </section>
    <p className="flex items-start gap-2 text-xs leading-6 text-amber-700"><AlertTriangle size={16} className="mt-1 shrink-0"/>برای رول سیم، مقدار ثبت‌شده ممکن است اعلامی باشد. تأیید رسید به‌تنهایی اندازه‌گیری واقعی متراژ یا آزادسازی برای تولید نیست.</p>
  </main>;
}
