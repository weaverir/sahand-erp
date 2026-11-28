"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Boxes, AlertTriangle } from "lucide-react";
type Order={id:string;orderNumber:string;status:string;plannedQuantity:string;productProfile:{item:{sku:string;name:string;baseUnit:string}}};
type Plan={orderNumber:string;plannedPieces:number;kitSize:number;notice:string;kits:{planKey:string;sequence:number;targetFinishedPieces:number;status:string;materials:{sku:string;name:string;unit:string;required:string;handling:string}[]}[]};
const ctrl="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-900 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#202944] group-data-[theme=dark]/theme:text-white";
async function read<T>(url:string):Promise<T>{const r=await fetch(url,{credentials:"same-origin",cache:"no-store"});const b=await r.json() as {success:boolean;data:T;error?:string};if(!r.ok||!b.success)throw new Error(b.error||"دریافت داده ناموفق بود.");return b.data;}
export default function IssuePlanClient(){
  const [orders,setOrders]=useState<Order[]>([]);const [selected,setSelected]=useState("");const [plan,setPlan]=useState<Plan|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(false);
  useEffect(()=>{let cancelled=false;void read<{orders:Order[]}>("/api/production/material-issue/orders").then(r=>{if(!cancelled)setOrders(r.orders)}).catch((e:unknown)=>{if(!cancelled)setError(e instanceof Error?e.message:"خطا در لیست دستور ساخت.")});return()=>{cancelled=true}},[]);
  async function calculate(){if(!selected)return;setError("");setPlan(null);setLoading(true);try{const result=await read<Plan>(`/api/production/material-issue/plan?workOrderId=${encodeURIComponent(selected)}`);setPlan(result)}catch(e){setError(e instanceof Error?e.message:"محاسبه ناموفق بود.")}finally{setLoading(false)}}
  return <main dir="rtl" className="space-y-6">
    <header className="rounded-3xl border border-slate-200 bg-white/80 p-6 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <Link href="/warehouse" className="mb-3 flex items-center gap-2 text-xs text-blue-600"><ArrowRight size={15}/> بازگشت به انبار</Link>
      <h1 className="flex items-center gap-2 text-xl font-black text-slate-900 group-data-[theme=dark]/theme:text-white"><Boxes/> برنامه کیت‌های ۱۰۰تایی تولید</h1>
      <p className="mt-3 text-sm leading-7 text-slate-600 group-data-[theme=dark]/theme:text-slate-300">بعد از آزادشدن دستور ساخت، نیاز مواد هر گروه حداکثر ۱۰۰ محصول را از BOM تأییدشده محاسبه می‌کند. این فقط پیش‌نمایش است؛ QR فیزیکی و حواله هنوز صادر نمی‌شوند.</p>
    </header>
    <section className="rounded-3xl border border-slate-200 bg-white/80 p-5 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <label className="mb-2 block text-xs font-semibold">دستور ساخت آزادشده</label>
      <div className="flex flex-col gap-2 md:flex-row"><select className={ctrl} value={selected} onChange={e=>{setSelected(e.target.value);setPlan(null)}}><option value="">انتخاب دستور ساخت</option>{orders.map(o=><option key={o.id} value={o.id}>{o.orderNumber} — {o.productProfile.item.name} — {o.plannedQuantity} عدد</option>)}</select><button type="button" onClick={()=>void calculate()} disabled={!selected||loading} className="shrink-0 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">{loading?"در حال محاسبه...":"محاسبه کیت‌ها"}</button></div>
      {orders.length===0?<p className="mt-3 text-xs text-amber-700">دستور ساخت با وضعیت RELEASED یا IN_PROGRESS برای نمایش موجود نیست.</p>:null}
      {error?<p role="alert" className="mt-3 text-sm text-red-600">{error}</p>:null}
    </section>
    {plan&&<section className="rounded-3xl border border-slate-200 bg-white/80 p-5 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/80">
      <h2 className="text-base font-bold">{plan.orderNumber} — {plan.plannedPieces.toLocaleString("fa-IR")} محصول — {plan.kits.length.toLocaleString("fa-IR")} کیت برنامه‌ریزی‌شده</h2>
      <div className="mt-4 space-y-3">{plan.kits.slice(0,25).map(kit=><article key={kit.planKey} className="rounded-2xl border border-slate-200/80 p-3 group-data-[theme=dark]/theme:border-white/10"><strong className="text-sm">کیت شماره {kit.sequence} — هدف {kit.targetFinishedPieces} محصول</strong><ul className="mt-2 space-y-1 text-xs text-slate-600 group-data-[theme=dark]/theme:text-slate-300">{kit.materials.map(m=><li key={m.sku}>• {m.name} ({m.sku}) — {m.required} {m.unit} {m.handling==="MEASURED_BULK"?"— ماده متری/وزنی، تحویل فیزیکی باید اندازه‌گیری شود":""}</li>)}</ul></article>)}</div>
      {plan.kits.length>25?<p className="mt-3 text-xs text-slate-500">برای جلوگیری از شلوغی صفحه، فقط ۲۵ کیت نخست نمایش داده شده‌اند. مجموع {plan.kits.length} کیت محاسبه شده است.</p>:null}
      <p className="mt-4 flex gap-2 text-xs leading-7 text-amber-700"><AlertTriangle size={17} className="mt-1 shrink-0"/>{plan.notice} قبل از تحویل واقعی باید موجودی، رزرو، محل، شناسه بسته و تحویل‌گیرنده کنترل شود.</p>
    </section>}
  </main>;
}
