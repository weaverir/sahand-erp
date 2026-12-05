import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError, parseQuotationPage } from "@/modules/sales/quotation-pricing-policy";
import { readQuotationDrafts } from "@/modules/sales/quotation-draft-service";
import { orderTheme, orderHero, orderPanel, orderMuted, orderButton, orderPrimary } from "@/components/orders/order-ui";
type Params=Promise<Record<string,string|string[]|undefined>>;
const money=(value:string)=>new Intl.NumberFormat("fa-IR").format(BigInt(value));
const date=new Intl.DateTimeFormat("fa-IR",{timeZone:"Asia/Tehran",dateStyle:"medium",timeStyle:"short"});
async function Workspace({searchParams}:{searchParams:Params}) {
  const user=await requirePagePermission(QUOTE_VIEW);
  let result:Awaited<ReturnType<typeof readQuotationDrafts>>;
  try {result=await readQuotationDrafts(user.id,parseQuotationPage(await searchParams));}
  catch(error){
    if(error instanceof QuotationError&&error.statusCode===403)redirect("/forbidden");
    if(error instanceof QuotationError&&error.statusCode===400)return <main dir="rtl" className={orderTheme}><p role="alert">{error.message}</p><Link className={orderButton} href="/sales/quotations">بازگشت</Link></main>;
    throw error;
  }
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><p className="text-xs text-blue-100">Sahand ERP / فروش</p><h1 className="mt-1 text-2xl font-black">مدیریت پیش‌فاکتورها</h1><p className="mt-2 text-sm text-blue-100">ثبت، ویرایش و صدور پیش‌فاکتور؛ بدون تأیید مالی یا ایجاد سفارش.</p></div></header>
    <div className="flex flex-wrap items-center gap-2">{result.writable&&<Link href="/sales/quotations/new" className={orderPrimary}>+ پیش‌فاکتور جدید</Link>}<Link href="/sales/quotations/issued" className={orderButton}>اسناد ارجاع‌شده و تبدیل‌شده</Link></div>
    <section className={`${orderPanel} grid gap-3`}><h2 className="font-black">پیش‌نویس‌های دارای محاسبات نسخه جدید</h2><p className={orderMuted}>{result.count.toLocaleString("fa-IR")} سند · {result.writable?"مجوز ثبت فعال":"فقط مشاهده"} · سوابق قدیمی در این صفحه تغییر نمی‌کنند.</p>
      {result.rows.length===0&&<p>پیش‌نویسی ثبت نشده است.</p>}
      {result.rows.map(row=><article key={row.id} className="grid min-w-0 gap-2 rounded-xl border border-[var(--ord-border)] p-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_auto] lg:items-start"><div className="min-w-0 [overflow-wrap:anywhere]"><h3 className="font-bold">{row.customer.name} ({row.customer.code})</h3><p className={orderMuted}><span dir="ltr" className="break-all">{row.quoteNumber}</span> · {date.format(row.createdAt)} · {row._count.lines.toLocaleString("fa-IR")} ردیف</p></div>{row.summary?<div className="grid min-w-0 gap-1 text-sm sm:grid-cols-2 [overflow-wrap:anywhere]"><span>ناخالص: {money(row.summary.gross)} ریال</span><span>تخفیف: {money(row.summary.discount)} ریال</span><span>خالص: {money(row.summary.net)} ریال</span><span>ارزش افزوده ({row.summary.vatRate}٪): {money(row.summary.vat)} ریال</span><b>نهایی: {money(row.summary.total)} ریال</b></div>:<p role="alert">محاسبات ذخیره‌شده قابل تأیید نیست؛ مبلغ نمایش داده نمی‌شود.</p>}<Link href={`/sales/quotations/${row.id}`} className={`${orderButton} justify-self-start`}>باز کردن پیش‌نویس</Link><details className="lg:col-span-3"><summary className="cursor-pointer py-2 text-sm font-bold">اقلام و توضیحات پیش‌نویس</summary><div className="grid gap-2">{row.lines.map(line=><div key={line.id} className="rounded-lg bg-[var(--ord-subtle)] p-2 text-sm"><b>{line.lineNumber} ـ {line.item.name} ({line.item.sku})</b><p>مقدار: <span dir="ltr">{line.quantity}</span> {line.item.baseUnit} · قیمت واحد: <span dir="ltr">{line.unitPrice}</span> ریال · تخفیف: {line.discountAmount!==null?`${line.discountAmount} ریال کل ردیف`:`${line.discountPercent}٪`}</p></div>)}{row.notes&&<p className="break-words text-sm">{row.notes}</p>}{row._count.lines>row.lines.length&&<p role="alert">فهرست اقلام ناقص است؛ نیازمند بررسی.</p>}</div></details></article>)}
      <nav className="flex flex-wrap items-center justify-center gap-3" aria-label="صفحه‌بندی">{result.page>1&&<Link className={orderButton} href={`/sales/quotations?page=${result.page-1}`}>قبلی</Link>}<span className={orderMuted}>صفحه {result.page.toLocaleString("fa-IR")} از {result.pages.toLocaleString("fa-IR")}</span>{result.page<result.pages&&result.page<9999&&<Link className={orderButton} href={`/sales/quotations?page=${result.page+1}`}>بعدی</Link>}</nav>
    </section>
  </main>;
}
export default function Page({searchParams}:{searchParams:Params}) {return <Suspense fallback={<p>در حال دریافت پیش‌نویس‌ها…</p>}><Workspace searchParams={searchParams}/></Suspense>;}
