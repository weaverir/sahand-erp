import Link from "next/link";
import { ArrowLeft, Bell, ClipboardList, LockKeyhole, PackageSearch, ShoppingCart } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";
import { readDesk } from "@/modules/sales/order-service";
import { readQuotationDrafts } from "@/modules/sales/quotation-draft-service";
import { readIssuedQuotations } from "@/modules/sales/quotation-document-service";
import { orderTheme, orderHero, orderPanel, orderMuted, stageMeta } from "@/components/orders/order-ui";

export default async function SalesPage() {
  const user = await requirePagePermission("sales.sales_order.view");
  const grant = await checkPermission({userId:user.id,permission:"sales.sales_order.view"});
  const canOpen = grant.allowed && grant.scopes.includes("ALL");
  const catalogGrants=canOpen?await Promise.all(["items.items.view","production.work_order.view"].map(permission=>checkPermission({userId:user.id,permission}))):[];
  const canCatalog=canOpen&&catalogGrants.length===2&&catalogGrants.every(g=>g.allowed&&g.scopes.includes("ALL"));
  const forecastGrants=canOpen?await Promise.all(["production.work_order.view","production.aps.view","warehouse.stock.view","items.items.view"].map(permission=>checkPermission({userId:user.id,permission}))):[];
  const canForecast=forecastGrants.length===4&&forecastGrants.every(g=>g.allowed&&!g.isSystemAdmin&&g.scopes.includes("ALL"));
  const centerGrant=canOpen?await checkPermission({userId:user.id,permission:"production.work_order.view"}):null;
  const canCenter=canOpen&&!grant.isSystemAdmin&&centerGrant?.allowed&&!centerGrant.isSystemAdmin&&centerGrant.scopes.includes("ALL");
  const [orders,drafts,issued]=canOpen?await Promise.all([
    readDesk(user.id,"sales",{stage:"ALL",q:"",page:1,id:null}).catch(()=>null),
    readQuotationDrafts(user.id,1).catch((error:unknown)=>typeof error==="object"&&error!==null&&"statusCode" in error&&error.statusCode===403?null:"unavailable" as const),
    readIssuedQuotations(user.id,1).catch((error:unknown)=>typeof error==="object"&&error!==null&&"statusCode" in error&&error.statusCode===403?null:"unavailable" as const),
  ]):[null,null,null];
  const total=orders?.counts.reduce((sum,row)=>sum+row.count,0)??0;
  const format=(value:number)=>value.toLocaleString("fa-IR");
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div className="flex min-w-0 items-start gap-3"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15"><ShoppingCart size={28} aria-hidden="true"/></span><div className="min-w-0"><p className="text-xs text-blue-100">Sahand ERP / فضای کاری فروش</p><h1 className="mt-1 text-2xl font-black">میز کار فروش</h1><p className="mt-2 max-w-xl text-sm leading-7 text-blue-100">بررسی سفارش‌های مشتری، هماهنگی تولید و پیگیری خروج کالا از انبار.</p></div></div></header>
    {drafts&&drafts!=="unavailable"&&drafts.writable&&<Link href="/sales/quotations/new" className="inline-flex min-h-11 items-center justify-center justify-self-start rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500">+ ثبت پیش‌فاکتور جدید</Link>}
    {canOpen&&<section aria-label="شاخص‌های واقعی فروش" className="grid min-w-0 gap-3">
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        {orders&&<><article className={orderPanel}><p className={orderMuted}>کل سفارش‌های دارای پرونده بررسی</p><p className="mt-2 text-3xl font-black tabular-nums">{format(total)}</p></article><article className={orderPanel}><p className={orderMuted}>در انتظار بررسی فروش</p><p className="mt-2 text-3xl font-black tabular-nums">{format(orders.counts.find(row=>row.stage==="SALES_PENDING")?.count??0)}</p></article></>}
        {drafts&&drafts!=="unavailable"&&<article className={orderPanel}><p className={orderMuted}>پیش‌نویس‌های دارای محاسبات جدید</p><p className="mt-2 text-3xl font-black tabular-nums">{format(drafts.count)}</p></article>}
        {issued&&issued!=="unavailable"&&<article className={orderPanel}><p className={orderMuted}>ارجاع‌شده یا تبدیل‌شده به سفارش</p><p className="mt-2 text-3xl font-black tabular-nums">{format(issued.count)}</p></article>}
      </div>
      {(drafts==="unavailable"||issued==="unavailable")&&<p role="alert" className={orderPanel}>بخشی از شاخص‌های پیش‌فاکتور در دسترس نیستند؛ برای بررسی به صفحه اسناد مراجعه کنید.</p>}
      {!orders&&<p role="alert" className={orderPanel}>شاخص‌های سفارش‌ها در دسترس نیستند؛ مقدار نامعلوم به‌صورت صفر نمایش داده نمی‌شود.</p>}
      {orders&&<div className="grid min-w-0 items-start gap-3 xl:grid-cols-2">
        <figure className={`${orderPanel} grid gap-3`} aria-label="توزیع واقعی مراحل سفارش"><h2 className="font-bold">وضعیت بررسی سفارش‌ها</h2><p className={orderMuted}>بر اساس کل پرونده‌های قابل مشاهده؛ نه پیشرفت فیزیکی تولید یا تحویل مشتری.</p>{(Object.keys(stageMeta) as (keyof typeof stageMeta)[]).map(stage=>{const count=orders.counts.find(row=>row.stage===stage)?.count??0;return <div key={stage} className="grid gap-1"><div className="flex justify-between gap-2 text-sm"><span>{stageMeta[stage].label}</span><b className="tabular-nums">{format(count)}</b></div><div className="h-2 overflow-hidden rounded-full bg-[var(--ord-subtle)]" aria-hidden="true"><div className="h-full rounded-full" style={{width:total?`${count/total*100}%`:"0%",backgroundColor:stageMeta[stage].color}}/></div></div>;})}</figure>
        <section className={`${orderPanel} grid gap-3`} aria-label="آخرین سفارش‌ها"><h2 className="font-bold">آخرین سفارش‌ها</h2>{orders.rows.length===0?<p className={orderMuted}>سفارشی ثبت نشده است.</p>:<div className="divide-y divide-[var(--ord-border)]">{orders.rows.slice(0,5).map(row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"><div className="min-w-0"><b className="block break-all" dir="ltr">{row.number}</b><span className={orderMuted}>{row.customer}</span></div><span className={`rounded-lg px-2 py-1 text-xs font-bold ${stageMeta[row.stage].tone}`}>{stageMeta[row.stage].label}</span></div>)}</div>}<p className={orderMuted}>برای جزئیات و عملیات، کارتابل سفارش‌ها را باز کنید.</p></section>
      </div>}
    </section>}
    {canOpen ? <section className="grid min-w-0 gap-3 md:grid-cols-2" aria-label="مسیرهای قابل دسترسی فروش">
      {canCatalog&&<Link href="/sales/catalog" className={`${orderPanel} flex min-h-28 flex-col gap-2 hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)]`}><span className="grid size-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-800 group-data-[theme=dark]/theme:bg-emerald-400/15 group-data-[theme=dark]/theme:text-emerald-200"><PackageSearch size={24} aria-hidden="true"/></span><h2 className="font-bold">کاتالوگ محصولات نهایی</h2><p className={`${orderMuted} flex-1`}>مشاهده مشخصات فنی، BOM مصوب و مسیرهای تولید محصولات.</p><span className="flex items-center justify-between text-sm font-bold text-[var(--ord-accent)]">مشاهده کاتالوگ <ArrowLeft size={18} aria-hidden="true"/></span></Link>}
      {canCatalog&&<Link href="/sales/production" className={`${orderPanel} flex min-h-28 flex-col gap-2 hover:border-[var(--ord-accent)]`}><h2 className="font-bold">پایش تولید برای فروش</h2><p className={`${orderMuted} flex-1`}>دستورهای فعال، موعد پیشنهادی و مصوب، ظرفیت و پیشرفت مستند؛ فقط خواندنی.</p><span className="text-sm font-bold text-[var(--ord-accent)]">مشاهده تولید</span></Link>}
      <Link href="/sales/orders" className={`${orderPanel} flex min-h-28 flex-col gap-2 hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)]`}><span className="grid size-12 place-items-center rounded-2xl bg-blue-100 text-blue-800 group-data-[theme=dark]/theme:bg-blue-400/15 group-data-[theme=dark]/theme:text-blue-200"><ClipboardList size={24} aria-hidden="true"/></span><h2 className="font-bold">کارتابل سفارش‌های مشتری</h2><p className={`${orderMuted} flex-1`}>ثبت، بررسی و مشاهده وضعیت سفارش؛ بر اساس مجوزهای شما.</p><span className="flex items-center justify-between text-sm font-bold text-[var(--ord-accent)]">ورود به کارتابل <ArrowLeft size={18} aria-hidden="true"/></span></Link>
      <Link href="/sales/orders/changes" className={`${orderPanel} flex min-h-28 flex-col gap-2 hover:border-[var(--ord-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ord-accent)]`}><span className="grid size-12 place-items-center rounded-2xl bg-teal-100 text-teal-800 group-data-[theme=dark]/theme:bg-teal-400/15 group-data-[theme=dark]/theme:text-teal-200"><Bell size={24} aria-hidden="true"/></span><h2 className="font-bold">رخدادهای برنامه تولید</h2><p className={`${orderMuted} flex-1`}>نسخه‌های تصویب یا ابطال‌شده و تغییرات برنامه پایان عملیات.</p><span className="flex items-center justify-between text-sm font-bold text-[var(--ord-accent)]">مشاهده رخدادها <ArrowLeft size={18} aria-hidden="true"/></span></Link>
      {canCenter&&<Link href="/production/aps/center" className={`${orderPanel} flex flex-col gap-3`}><h2 className="font-bold">مرکز یکپارچه SIPE</h2><p className={orderMuted}>پایش مشترک فروش، تولید و تأمین در محدوده مجوزهای شما.</p></Link>}
      {canForecast&&<Link href="/production/aps/supply" className={`${orderPanel} flex flex-col gap-3`}><h2 className="font-bold">پیش‌بینی مشروط پایان تولید</h2><p className={orderMuted}>سناریوی غیرقطعی ظرفیت و آمادگی مواد؛ فقط با مجوز سراسری تولید و انبار.</p><span className="text-sm font-bold text-[var(--ord-accent)]">مشاهده پیش‌بینی</span></Link>}
    </section>:<section className={`${orderPanel} flex items-start gap-3`}><LockKeyhole size={23} className="shrink-0 text-[var(--ord-muted)]" aria-hidden="true"/><div><h2 className="font-bold">کارتابل سراسری در دسترس نیست</h2><p className={orderMuted}>مشاهده سفارش‌های شرکت نیاز به مجوز سراسری فروش دارد.</p></div></section>}
  </main>;
}
