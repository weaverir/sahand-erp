import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { STOCK_REQUEST_GRANTS, STOCK_REQUEST_STATES, StockProductionRequestError, parseStockRequestQuery, tehranDate, type StockRequestDesk, type StockRequestState } from "@/modules/sales/stock-production-request-policy";
import { readStockProductionRequests } from "@/modules/sales/stock-production-request-service";
import { orderTheme, orderHero, orderPanel, orderMuted, orderButton } from "@/components/orders/order-ui";
import { StockRequestForm, StockReviewForm } from "./forms";
const labels:Record<StockRequestState|"ALL",string>={ALL:"همه درخواست‌ها",SUBMITTED:"در انتظار بررسی",APPROVED:"تقاضای تأییدشده",REJECTED:"ردشده"};
const date=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",dateStyle:"medium",timeStyle:"short"});
const day=new Intl.DateTimeFormat("fa-IR",{timeZone:"UTC",dateStyle:"medium"});
export type StockRequestSearchParams=Promise<Record<string,string|string[]|undefined>>;
export default async function StockRequestWorkspace({desk,searchParams}:{desk:StockRequestDesk;searchParams:StockRequestSearchParams}){
  const user=await requirePagePermission(STOCK_REQUEST_GRANTS[desk].view);
  const base=`/${desk}/stock-requests`;
  let query:ReturnType<typeof parseStockRequestQuery>;
  let result:Awaited<ReturnType<typeof readStockProductionRequests>>;
  try{query=parseStockRequestQuery(await searchParams);result=await readStockProductionRequests(user.id,desk,query);}
  catch(error){if(error instanceof StockProductionRequestError&&error.statusCode===403)redirect("/forbidden");if(error instanceof StockProductionRequestError&&error.statusCode===400)return <main dir="rtl" className={orderTheme}><p role="alert">{error.message}</p><Link className={orderButton} href={base}>بازگشت</Link></main>;throw error;}
  const href=(status:StockRequestState|"ALL",page=1)=>`${base}?${new URLSearchParams({status,page:String(page)})}`;
  const createId=desk==="sales"&&result.writable?randomUUID():null;
  const today=tehranDate(new Date());
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><p className="text-xs text-blue-100">Sahand ERP / {desk==="sales"?"فروش":"تولید"}</p><h1 className="mt-1 text-2xl font-black">{desk==="sales"?"درخواست تولید مازاد":"کارتابل بررسی تولید مازاد"}</h1><p className="mt-2 text-sm leading-7 text-blue-100">درخواست مستقل برای افزایش موجودی محصول نهایی؛ بدون مشتری، فاکتور یا سفارش فروش.</p></div></header>
    {createId&&<details className={`${orderPanel} group !p-0`}><summary className="cursor-pointer rounded-xl px-4 py-4 font-bold text-[var(--ord-accent)]">+ ثبت درخواست تولید مازاد</summary><div className="border-t border-[var(--ord-border)] p-2 sm:p-3"><StockRequestForm key={createId} id={createId} today={today}/></div></details>}
    <section className={`${orderPanel} grid gap-3`}><div className="flex flex-wrap gap-2">{(["ALL",...STOCK_REQUEST_STATES] as const).map(s=><Link className={`${orderButton} ${query.status===s?"border-blue-600 font-black":""}`} aria-current={query.status===s?"page":undefined} key={s} href={href(s)}>{labels[s]}</Link>)}</div><p className={orderMuted}>{result.total.toLocaleString("fa-IR")} درخواست مطابق فیلتر · {result.writable?"مجوز اقدام فعال":"فقط مشاهده"}</p></section>
    {result.rows.length===0&&<p className={orderPanel}>درخواستی مطابق فیلتر وجود ندارد.</p>}
    {result.rows.map(row=><article key={row.id} className={`${orderPanel} grid gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black break-words">{row.productName} <span dir="ltr">({row.sku})</span></h2><span className="rounded-full bg-[var(--ord-subtle)] px-3 py-1 text-xs font-bold">{row.workOrder?"دارای دستور ساخت":labels[row.status]}</span></div>
      <div className="grid gap-2 sm:grid-cols-3"><div><p className={orderMuted}>تعداد درخواستی</p><p className="text-xl font-black">{row.quantity.toLocaleString("fa-IR")} عدد</p></div><div><p className={orderMuted}>موعد موردنیاز (غیرقطعی)</p><p>{row.requestedDate?day.format(row.requestedDate):"تعیین نشده"}</p></div><div><p className={orderMuted}>ثبت‌کننده</p><p>{row.createdBy.fullName} · {date.format(row.createdAt)}</p></div></div>
      {(!row.item.isActive||row.item.sku!==row.sku)&&<p className="text-sm text-amber-600">اطلاعات پایه کالا تغییر کرده یا غیرفعال است.</p>}
      <p className="text-sm whitespace-pre-wrap break-words leading-7">{row.reason}</p>
      {row.reviewNote&&<div className="rounded-xl bg-[var(--ord-subtle)] p-3"><p className={orderMuted}>بررسی: {row.reviewedBy?.fullName} · {row.reviewedAt?date.format(row.reviewedAt):""}</p><p className="whitespace-pre-wrap break-words text-sm">{row.reviewNote}</p></div>}
      {row.status==="APPROVED"&&!row.workOrder&&<p className={orderMuted}>تقاضا تأیید شده؛ هنوز دستور ساخت و رزرو مواد ایجاد نشده است.</p>}
      {row.workOrder&&<p className={orderMuted}>دستور ساخت: <span dir="ltr">{row.workOrder.orderNumber}</span> · وضعیت: <span dir="ltr">{row.workOrder.status}</span> · وجود دستور ساخت به معنی تولید یا ورود کالا به انبار نیست.</p>}
      {row.canRelease&&<Link className={`${orderButton} justify-self-start`} href={`/production/stock-requests/${row.id}/release`}>بررسی مواد و آزادسازی دستور ساخت</Link>}
      {row.canReview&&<StockReviewForm key={`${row.id}:${row.version}`} id={row.id} version={row.version}/>}
    </article>)}
    <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="صفحه‌بندی درخواست‌ها">{result.page>1&&<Link className={orderButton} href={href(query.status,result.page-1)}>قبلی</Link>}<span className={orderMuted}>صفحه {result.page.toLocaleString("fa-IR")} از {result.pages.toLocaleString("fa-IR")}</span>{result.page<result.pages&&result.page<9999&&<Link className={orderButton} href={href(query.status,result.page+1)}>بعدی</Link>}</nav>
  </main>;
}
