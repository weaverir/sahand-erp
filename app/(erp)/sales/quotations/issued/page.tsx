import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError, parseQuotationPage } from "@/modules/sales/quotation-pricing-policy";
import { readIssuedQuotations } from "@/modules/sales/quotation-document-service";
import { orderTheme, orderPanel, orderButton, orderHero } from "@/components/orders/order-ui";
type Params=Promise<Record<string,string|string[]|undefined>>;
async function Workspace({searchParams}:{searchParams:Params}) {
  const user=await requirePagePermission(QUOTE_VIEW);
  let result:Awaited<ReturnType<typeof readIssuedQuotations>>;
  try{result=await readIssuedQuotations(user.id,parseQuotationPage(await searchParams));}catch(error){if(error instanceof QuotationError&&error.statusCode===403)redirect("/forbidden");if(error instanceof QuotationError)return <main className={orderTheme}><p role="alert">{error.message}</p><Link href="/sales/quotations/issued">بازگشت</Link></main>;throw error;}
  return <main dir="rtl" className={orderTheme}><header className={orderHero}><div><h1 className="text-2xl font-black">اسناد ارجاع‌شده فروش</h1><p>پیش‌فاکتورهای ارسال‌شده به حسابداری یا تبدیل‌شده؛ ارجاع به معنی تأیید مالی یا تحویل نیست.</p></div></header><Link className={`${orderButton} justify-self-start`} href="/sales/quotations">پیش‌نویس‌ها</Link><section className={`${orderPanel} grid gap-3`}><p>{result.count.toLocaleString("fa-IR")} سند</p>{result.rows.length===0&&<p>سندی صادر نشده است.</p>}{result.rows.map(row=><div key={row.id} className="grid min-w-0 items-center gap-2 rounded-lg border border-[var(--ord-border)] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><span dir="ltr" className="break-all">{row.quoteNumber}</span><span>{new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium",timeZone:"Asia/Tehran"}).format(row.issueDate)}</span><Link className={orderButton} href={`/sales/quotations/${row.id}`}>مشاهده سند</Link></div>)}<nav className="flex flex-wrap justify-center gap-3">{result.page>1&&<Link className={orderButton} href={`/sales/quotations/issued?page=${result.page-1}`}>قبلی</Link>}<span>{result.page} / {result.pages}</span>{result.page<result.pages&&result.page<9999&&<Link className={orderButton} href={`/sales/quotations/issued?page=${result.page+1}`}>بعدی</Link>}</nav></section></main>;
}
export default function Page({searchParams}:{searchParams:Params}){return <Suspense fallback={<p>در حال دریافت اسناد…</p>}><Workspace searchParams={searchParams}/></Suspense>;}
