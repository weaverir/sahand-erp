import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { REQUEST_GRANTS, REQUEST_STATES, ProductRequestError, parseProductRequestQuery, type RequestDesk, type RequestState } from "@/modules/sales/product-request-policy";
import { readProductRequests } from "@/modules/sales/product-request-service";
import { orderTheme, orderHero, orderPanel, orderMuted, orderButton } from "@/components/orders/order-ui";
import { ProductRequestForm, ProductReviewForm } from "./forms";
const labels: Record<RequestState|"ALL",string>={ALL:"همه درخواست‌ها",SUBMITTED:"در انتظار بررسی",IN_REVIEW:"در دست بررسی",COMPLETED:"تکمیل‌شده",REJECTED:"ردشده"};
const date=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",dateStyle:"medium",timeStyle:"short"});
export type RequestSearchParams=Promise<Record<string,string|string[]|undefined>>;
export default async function ProductRequestWorkspace({desk,searchParams}:{desk:RequestDesk;searchParams:RequestSearchParams}) {
  const user=await requirePagePermission(REQUEST_GRANTS[desk].view);
  const base=`/${desk}/product-requests`;
  let query:ReturnType<typeof parseProductRequestQuery>;
  let result:Awaited<ReturnType<typeof readProductRequests>>;
  try {
    query=parseProductRequestQuery(await searchParams);
    result=await readProductRequests(user.id,desk,query);
  } catch(error) {
    if(error instanceof ProductRequestError&&error.statusCode===403) redirect("/forbidden");
    if(error instanceof ProductRequestError&&error.statusCode===400) return <main dir="rtl" className={orderTheme}><p role="alert">{error.message}</p><Link className={orderButton} href={base}>بازگشت</Link></main>;
    throw error;
  }
  const href=(status:RequestState|"ALL",page=1)=>`${base}?${new URLSearchParams({status,page:String(page)})}`;
  const createId=desk==="sales"&&result.writable?randomUUID():null;
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><p className="text-xs text-blue-100">Sahand ERP / {desk==="sales"?"فروش":"تولید"}</p><h1 className="mt-1 text-2xl font-black">{desk==="sales"?"درخواست تعریف محصول":"کارتابل بررسی فنی محصول"}</h1><p className="mt-2 text-sm leading-7 text-blue-100">درخواست مستقل از سفارش فروش و دستور تولید؛ تکمیل فقط با محصول واقعی و BOM و مسیر ساخت مصوب.</p></div></header>
    {createId&&<details className={`${orderPanel} group !p-0`}><summary className="cursor-pointer rounded-xl px-4 py-4 font-bold text-[var(--ord-accent)]">+ ثبت درخواست تعریف محصول</summary><div className="border-t border-[var(--ord-border)] p-2 sm:p-3"><ProductRequestForm key={createId} id={createId}/></div></details>}
    {desk==="production"&&result.writable&&<section className={orderPanel}><h2 className="font-bold">مسیر تکمیل فنی</h2><p className={orderMuted}>با مجوزهای قبلی خود، کالا و BOM را در بخش کالاها و مسیر ساخت را در بخش مسیرهای تولید تعریف و تصویب کنید. سپس کد کالا را در همین درخواست ثبت کنید. مجوز بررسی به‌تنهایی اجازه تغییر BOM نمی‌دهد.</p></section>}
    <section className={`${orderPanel} grid gap-3`}><div className="flex flex-wrap gap-2">{(["ALL",...REQUEST_STATES] as const).map(s=><Link className={`${orderButton} ${query.status===s?"border-blue-600 font-black":""}`} aria-current={query.status===s?"page":undefined} key={s} href={href(s)}>{labels[s]}</Link>)}</div><p className={orderMuted}>{result.total.toLocaleString("fa-IR")} درخواست مطابق فیلتر · {result.writable?"مجوز اقدام فعال":"فقط مشاهده"}</p></section>
    {result.rows.length===0&&<p className={orderPanel}>درخواستی مطابق فیلتر وجود ندارد.</p>}
    {result.rows.map(row=><article key={row.id} className={`${orderPanel} grid gap-2`}><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-black break-words">{row.title}</h2><span className="rounded-full bg-[var(--ord-subtle)] px-3 py-1 text-xs font-bold">{labels[row.status]}</span></div><p className={orderMuted}>ثبت‌کننده: {row.createdBy.fullName} · {date.format(row.createdAt)} · نسخه {row.version.toLocaleString("fa-IR")}</p><p className="text-sm whitespace-pre-wrap break-words leading-7">{row.specification}</p>{row.targetSku&&<p className="text-sm">کد کالای درخواست: <b dir="ltr">{row.targetSku}</b></p>}{row.resolvedItem&&<p className="text-sm font-semibold">نتیجه ثبت‌شده: {row.resolvedItem.name} ({row.resolvedItem.sku}){!row.resolvedItem.isActive&&" — اکنون غیرفعال"}</p>}{row.reviewNote&&<div className="rounded-xl bg-[var(--ord-subtle)] p-3"><p className={orderMuted}>آخرین بررسی: {row.reviewedBy?.fullName} · {row.reviewedAt?date.format(row.reviewedAt):""}</p><p className="whitespace-pre-wrap break-words text-sm">{row.reviewNote}</p></div>}{row.status==="COMPLETED"&&<p className={orderMuted}>تکمیل تاریخی درخواست به معنی تضمین آمادگی فعلی، موجودی یا زمان تحویل نیست.</p>}{row.canReview&&<ProductReviewForm key={`${row.id}:${row.version}`} id={row.id} version={row.version} status={row.status} targetSku={row.targetSku}/>}</article>)}
    <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="صفحه‌بندی درخواست‌ها">{result.page>1&&<Link className={orderButton} href={href(query.status,result.page-1)}>قبلی</Link>}<span className={orderMuted}>صفحه {result.page.toLocaleString("fa-IR")} از {result.pages.toLocaleString("fa-IR")}</span>{result.page<result.pages&&result.page<9999&&<Link className={orderButton} href={href(query.status,result.page+1)}>بعدی</Link>}</nav>
  </main>;
}
