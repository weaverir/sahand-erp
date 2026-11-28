import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requirePagePermission } from '@/modules/permissions/page-access';
import { checkPermission } from '@/modules/permissions/access-control';
import { PackingReadinessError,PACKING_VIEW,parsePackingQuery } from '@/modules/warehouse/packing-readiness-policy';
import { readPackingReadiness } from '@/modules/warehouse/packing-readiness-service';
const path='/warehouse/packing-readiness';
const panel='rounded-2xl border border-slate-400/25 p-4 space-y-3';
const cell='px-3 py-2 text-right whitespace-nowrap';
const reasons:Record<string,string>={INITIAL_RESERVATION_CHANGED:'رزرو اولیه تغییر کرده است',RECEIPT_PENDING:'رسید در انتظار دریافت یا کنترل کیفیت',BATCH_NOT_ELIGIBLE:'بچ تأیید نشده یا منقضی است',LEDGER_MISMATCH:'مغایرت گردش یا رزرو انبار',RECEIPT_PROOF_INVALID:'مدرک دریافت محصول نهایی نامعتبر است',LOCATION_INACTIVE:'محل غیرفعال است',RESERVED_NOT_AVAILABLE:'رزرو معتبر کافی نیست',QUANTITY_SHORT:'کسری پوشش سفارش'};
export default async function PackingReadinessPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const user=await requirePagePermission('warehouse.stock.view');
 for(const permission of PACKING_VIEW){const g=await checkPermission({userId:user.id,permission});if(!g.allowed||!g.scopes.includes('ALL'))redirect('/forbidden');}
 const p=new URLSearchParams();for(const [key,value] of Object.entries(await searchParams)){if(Array.isArray(value))value.forEach(v=>p.append(key,v));else if(value!==undefined)p.append(key,value);}
 let data:Awaited<ReturnType<typeof readPackingReadiness>>|null=null;let error='';
 try{data=await readPackingReadiness(user.id,parsePackingQuery(p));}catch(e){if(!(e instanceof PackingReadinessError))throw e;if(e.statusCode===403)redirect('/forbidden');error=e.message;}
 const detail=data?.detail;
 const packingGrant=await checkPermission({userId:user.id,permission:"warehouse.packing.view"});
 const canPack=packingGrant.allowed&&packingGrant.scopes.includes("ALL");
 return <main dir="rtl" className="space-y-4 p-4">
  <header className={panel}><h1 className="text-xl font-bold">پیش‌بررسی بسته‌بندی سفارش</h1><p className="text-sm opacity-80">فقط بررسی موجودی رزروشده همان سفارش و محصول نهایی دریافتی و تأییدشده همان دستور ساخت. این گزارش رزرو جدید، بسته، حواله، ارسال یا تعهد تحویل ایجاد نمی‌کند.</p><Link href="/warehouse" className="underline text-sm">بازگشت به مرکز انبار</Link></header>
  <form action={path} className={panel}><label htmlFor="order" className="block font-medium">شماره دقیق سفارش فروش</label><div className="flex flex-wrap gap-2"><input id="order" name="order" dir="ltr" maxLength={128} required defaultValue={p.get('order')??''} className="min-w-0 rounded-xl border bg-transparent p-2 flex-1"/><button className="rounded-xl border px-4 py-2" type="submit">بررسی</button><Link className="rounded-xl border px-4 py-2" href={path}>فهرست اخیر</Link></div></form>
  {error&&<p role="alert" className={panel}>{error}</p>}
  {data&&!detail&&<section className={panel}><h2 className="font-bold">۵۰ سفارش اخیر آزادشده و بدون سند فعال تحویل</h2>{data.orders.length? <div className="flex flex-wrap gap-2">{data.orders.map(o=><Link key={o.orderNumber} className="rounded-lg border px-3 py-2" href={`${path}?${new URLSearchParams({order:o.orderNumber})}`}>{o.orderNumber}</Link>)}</div>:<p>سفارشی یافت نشد.</p>}</section>}
  {detail&&<section className={panel}>{canPack&&<p className="text-sm"><Link className="underline" href={`/warehouse/packing-manifests?${new URLSearchParams({order:detail.orderNumber})}`}>مشاهده یا ثبت پیش‌نویس بسته‌بندی این سفارش</Link> — اگر قبلاً پیش‌نویس ثبت شده، رزرو تکمیلی در این گزارش آزاد محسوب نمی‌شود.</p>}<h2 className="font-bold">سفارش {detail.orderNumber} — {detail.status==='COVERED_FOR_REVIEW'?'پوشش موجودی برای بررسی تأیید شد':'نیازمند بررسی / کسری'}</h2><p className="text-xs opacity-75">تصویر لحظه‌ای: {new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'}).format(new Date(data!.checkedAt))}. قبل از هر عملیات آینده باید دوباره اعتبارسنجی شود.</p>{detail.rows.map(r=><article key={r.lineId} className={panel}><h3 className="font-bold">{r.name} — {r.sku}</h3><div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">{[['تعداد سفارش',r.requested],['رزرو معتبر',r.reservedAvailable],['تولید تأییدشده',r.approvedProduction],['مانده آزاد تولید همان سفارش',r.producedAvailable],['پوشش پیشنهادی',r.proposed],['کسری',r.shortage]].map(([label,v])=><div className="rounded-lg border p-2" key={label}><div className="opacity-75">{label}</div><strong>{v}</strong></div>)}</div>{r.reasons.length>0&&<p role="status" className="text-sm">{r.reasons.map(v=>reasons[v]??v).join('، ')}</p>}<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['بچ','محل','رزرو همان سفارش','آزاد تولید همان سفارش','پیشنهادی'].map(v=><th key={v} className={cell}>{v}</th>)}</tr></thead><tbody>{r.candidates.map(c=><tr key={c.batchId+':'+c.locationId} className="border-t">{[c.batchNumber,c.locationName,c.reserved,c.producedFree,c.proposed].map((v,i)=><td className={cell} key={i}>{v}</td>)}</tr>)}</tbody></table></div></article>)}</section>}
 </main>;
}
