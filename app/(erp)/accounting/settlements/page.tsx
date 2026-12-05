import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { SETTLEMENT_VIEW, SettlementError, parseSettlementDesk, SETTLEMENT_FILTERS, type SettlementFilter } from "@/modules/accounting/quotation-settlement-policy";
import { listSettlementQuotes } from "@/modules/accounting/quotation-settlement-service";
import { orderTheme,orderPanel,orderHero,orderButton,orderMuted } from "@/components/orders/order-ui";
type Query=Promise<Record<string,string|string[]|undefined>>;
const labels:Record<SettlementFilter,string>={ALL:"همه اسناد",UNREVIEWED:"ارجاع جدید / بدون پرونده",PENDING:"در انتظار تأیید",APPROVED:"تأیید ثبت‌شده",CONVERTED:"ارسال‌شده به عملیات"};
const money=(value:string)=>new Intl.NumberFormat("fa-IR").format(BigInt(value));
async function Workspace({searchParams}:{searchParams:Query}) {
  const user=await requirePagePermission(SETTLEMENT_VIEW);
  let result:Awaited<ReturnType<typeof listSettlementQuotes>>;
  let query:ReturnType<typeof parseSettlementDesk>;
  try{query=parseSettlementDesk(await searchParams);result=await listSettlementQuotes(user.id,query.page,query.filter);}catch(error){if(error instanceof SettlementError&&error.statusCode===403)redirect("/forbidden");if(error instanceof SettlementError)return <p role="alert">{error.message} <Link href="/accounting/settlements">بازگشت</Link></p>;throw error;}
  const href=(filter:SettlementFilter,page=1)=>`/accounting/settlements?${new URLSearchParams({status:filter,page:String(page)})}`;
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><p className="text-xs text-blue-100">Sahand ERP / حسابداری</p><h1 className="mt-1 text-2xl font-black">کارتابل مالی فروش</h1><p className="mt-2 text-sm text-blue-100">پیش‌فاکتورهای نهایی‌شده توسط فروش؛ ثبت دریافت، بررسی وصول و تأیید شرایط مالی.</p></div></header>
    <section className={`${orderPanel} grid gap-3`}><nav className="flex flex-wrap gap-2" aria-label="فیلتر وضعیت پرونده">{SETTLEMENT_FILTERS.map(status=><Link key={status} aria-current={query.filter===status?"page":undefined} className={`${orderButton} ${query.filter===status?"ring-2 ring-[var(--ord-accent)]":""}`} href={href(status)}>{labels[status]}</Link>)}</nav>
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{labels[query.filter]}</h2><p className={orderMuted}>{result.count.toLocaleString("fa-IR")} سند مطابق فیلتر</p></div>
    <p className={orderMuted}>پیش‌نویس‌های چاپ‌شده قبل از ارجاع وارد کارتابل نمی‌شوند. تأیید ثبت‌شده به معنی وصول همه چک‌ها نیست.</p>
    {result.rows.length===0&&<p className="rounded-xl bg-[var(--ord-subtle)] p-5 text-sm">سندی مطابق فیلتر وجود ندارد.</p>}
    {result.rows.map(row=><article key={row.id} className="grid items-center gap-3 rounded-xl border border-[var(--ord-border)] p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
      <div className="min-w-0"><h3 className="font-bold break-words">{row.summary?.customerName??"مشخصات سند نیازمند بررسی"}</h3><p className={orderMuted}><span dir="ltr" className="break-all">{row.quoteNumber}</span> · {new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",dateStyle:"medium"}).format(row.issueDate)}</p>{row.summary&&<p className="text-xs">کد مشتری: {row.summary.customerCode}</p>}</div>
      <div className="min-w-0"><b className="break-all tabular-nums">{row.summary?`${money(row.summary.total)} ریال`:"مبلغ احراز نشده"}</b><p className={orderMuted}>{row.status==="CONVERTED"?"ارسال‌شده به عملیات · ":""}{row.financialCase?row.financialCase.approvedAt?"تأیید ثبت‌شده":"در انتظار تأیید مالی":"ارجاع جدید / بدون پرداخت"}</p></div>
      <Link className={orderButton} href={`/accounting/settlements/${row.id}`}>بررسی پرونده</Link></article>)}
    <nav className="flex items-center justify-center gap-3" aria-label="صفحه‌بندی">{result.page>1&&<Link className={orderButton} href={href(query.filter,result.page-1)}>قبلی</Link>}<span>{result.page.toLocaleString("fa-IR")} / {result.pages.toLocaleString("fa-IR")}</span>{result.page<result.pages&&result.page<9999&&<Link className={orderButton} href={href(query.filter,result.page+1)}>بعدی</Link>}</nav></section></main>;
}
export default function Page({searchParams}:{searchParams:Query}){return <Suspense fallback={<p>در حال دریافت پرونده‌ها…</p>}><Workspace searchParams={searchParams}/></Suspense>;}
