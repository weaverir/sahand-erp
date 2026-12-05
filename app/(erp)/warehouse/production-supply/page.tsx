import Link from 'next/link';
import {readSupplyForecastIndex} from '@/modules/warehouse/supply-forecast-service';
import { redirect } from 'next/navigation';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { DeskError } from '@/modules/sales/order-policy';
import { parseSupplyQuery } from '@/modules/warehouse/production-supply-policy';
import { readProductionSupply } from '@/modules/warehouse/production-supply-service';
const path='/warehouse/production-supply';
const units:Record<string,string>={PIECE:'عدد',METER:'متر',KILOGRAM:'کیلوگرم',GRAM:'گرم',LITER:'لیتر',BOX:'جعبه',ROLL:'رول',SET:'ست'};
const dateFmt=new Intl.DateTimeFormat('fa-IR',{timeZone:'UTC',year:'numeric',month:'long',day:'numeric'});
const date=(s:string)=>dateFmt.format(new Date(s+'T00:00:00.000Z'));
const exact=(s:string)=>{const [whole,fraction]=s.split('.');return (whole.replace(/\B(?=(\d{3})+(?!\d))/g,'٬')+(fraction?'٫'+fraction:'')).replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]);};
const button='inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-400/40 px-4 py-2 text-sm font-medium hover:bg-slate-400/10 focus-visible:outline-2 focus-visible:outline-teal-500';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const user=await requirePagePermission('warehouse.purchase_request.view');
  const params=new URLSearchParams();for(const [k,v] of Object.entries(await searchParams)){if(Array.isArray(v))v.forEach(s=>params.append(k,s));else if(v!==undefined)params.append(k,v);}
  let q:ReturnType<typeof parseSupplyQuery>,data:Awaited<ReturnType<typeof readProductionSupply>>;
  try{q=parseSupplyQuery(params);data=await readProductionSupply(user.id,q);}catch(e){if(e instanceof DeskError){if(e.statusCode===403)redirect('/forbidden');return <main dir="rtl" className="space-y-3"><h1 className="text-xl font-bold">درخواست تأمین کسری تولید</h1><p role="alert">{e.message}</p><Link href={path} className={button}>بازگشت به فهرست</Link></main>;}throw e;}
  let forecasts:Awaited<ReturnType<typeof readSupplyForecastIndex>>|null=null;
  try{forecasts=await readSupplyForecastIndex(user.id,data.rows.map(r=>r.id));}catch{/* Optional projection; existing supply list remains available. */}
  const byForecast=new Map((forecasts??[]).map(r=>[r.id,r]));
  const href=(page:number)=>`${path}?${new URLSearchParams({q:q.q,page:String(page)}).toString()}`;
  return <main dir="rtl" className="mx-auto max-w-[1500px] space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="mb-1 text-xs opacity-60">انبار / تأمین مواد</p><h1 className="text-xl font-black sm:text-2xl">درخواست تأمین کسری تولید</h1><p className="mt-2 text-sm leading-7 opacity-75">نیازهای ثبت‌شده خودکار در زمان تأیید تولید، به ترتیب تاریخ نیاز مواد.</p></div><div className="flex flex-wrap gap-2"><Link href={`${path}/preventive`} className={button}>مرکز تأمین پیشگیرانه</Link><Link href="/warehouse/purchase-requests" className={button}>کارتابل درخواست خرید</Link></div></header>
    <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-sm leading-7">فهرست زیر سند اولیه نیاز است. موعدهای اعلامی قدیمی فقط سوابق نسخه قبلی هستند و احراز کسری جاری در جزئیات انجام می‌شود. برای بررسی مانده جاری، رزروها، خریدهای در جریان و ثبت درخواست خرید مرتبط، «جزئیات تأمین» را انتخاب کنید.</p>
    <section className="space-y-4 rounded-xl border border-slate-400/25 p-3 sm:p-5">
      <form action={path} className="flex flex-wrap items-end gap-2"><label className="min-w-[12rem] flex-1 space-y-1 text-sm"><span>جست‌وجوی شماره سفارش یا دستور ساخت، کد یا نام ماده</span><input name="q" defaultValue={q.q} maxLength={80} placeholder="مثلاً CRM-001" className="block min-h-11 w-full rounded-lg border border-slate-400/40 bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-teal-500"/></label><button className="min-h-11 rounded-lg bg-teal-700 px-5 py-2 text-sm font-bold text-white hover:bg-teal-800">جست‌وجو</button>{q.q&&<Link href={path} className={button}>پاک کردن</Link>}</form>
      <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-right text-sm"><thead className="border-b border-slate-400/30 text-xs opacity-75"><tr>{['ماده اولیه','مرجع سفارش','محل نیاز','نیاز اولیه','پوشش اولیه','کسری ثبت‌شده','تاریخ نیاز','موعد تاریخی V1','پیگیری'].map(label=><th scope="col" key={label} className="px-2 py-3 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-400/20">{data.rows.map(r=><tr key={r.id}><td className="px-2 py-3"><p className="font-bold">{r.name}</p><p className="mt-1 text-xs opacity-70" dir="ltr">{r.sku}</p></td><td className="px-2 py-3"><span className="block" dir="ltr">{r.orderNumber}</span><span className="text-xs opacity-70">{r.origin==="STOCK_PRODUCTION"?"تولید مازاد":"سفارش فروش"}</span></td><td className="px-2 py-3">{r.warehouse}<span className="block text-xs opacity-70">{r.location}</span></td><td className="px-2 py-3 tabular-nums">{exact(r.required)} {units[r.unit]}</td><td className="px-2 py-3 tabular-nums">{exact(r.covered)} {units[r.unit]}</td><td className="px-2 py-3 font-bold text-amber-700 group-data-[theme=dark]/theme:text-amber-300 tabular-nums">{exact(r.quantity)} {units[r.unit]}</td><td className="px-2 py-3 whitespace-nowrap">{date(r.requiredBy)}</td><td className="px-2 py-3 whitespace-nowrap">{forecasts===null?"بررسی نشد":byForecast.get(r.id)?.invalid?"سابقه نامعتبر":byForecast.get(r.id)?.eta?date(byForecast.get(r.id)!.eta!):"نامشخص"}</td><td className="px-2 py-3"><Link href={`${path}/${encodeURIComponent(r.id)}`} className={button}>جزئیات تأمین</Link></td></tr>)}</tbody></table></div>
      {!data.rows.length&&<div className="rounded-lg border border-dashed border-slate-400/30 px-4 py-10 text-center"><p className="font-bold">درخواست تأمینی یافت نشد</p><p className="mt-2 text-sm opacity-75">هنگام تأیید سفارش دارای کسری، درخواست به این فهرست اضافه می‌شود.</p></div>}
      <nav aria-label="صفحه‌بندی" className="flex flex-wrap items-center justify-between gap-3 text-sm"><span>صفحه {exact(String(q.page))}</span><div className="flex gap-2">{q.page>1&&<Link href={href(q.page-1)} className={button}>قبلی</Link>}{data.hasNext&&q.page<200&&<Link href={href(q.page+1)} className={button}>بعدی</Link>}{data.hasNext&&q.page===200&&<span>جست‌وجو را محدودتر کنید.</span>}</div></nav>
    </section>
  </main>;
}
