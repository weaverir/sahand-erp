import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { SettlementError } from "@/modules/accounting/quotation-settlement-policy";
import { readFinalInvoice } from "@/modules/sales/final-invoice-service";
import { orderTheme, orderPanel, orderButton, orderHero } from "@/components/orders/order-ui";
import InvoiceForm from "./issue-form";
import ReleaseForm from "./release-form";
import DocumentLines from "../../document-lines";
const money=(v:string)=>new Intl.NumberFormat("fa-IR").format(BigInt(v));
async function Workspace({params}:{params:Promise<{id:string}>}){
  const user=await requirePagePermission(QUOTE_VIEW),{id}=await params;
  let r:Awaited<ReturnType<typeof readFinalInvoice>>;
  try{r=await readFinalInvoice(user.id,id);}catch(error){if(error instanceof QuotationError||error instanceof SettlementError){if(error.statusCode===403)redirect("/forbidden");return <main className={orderTheme} dir="rtl"><p role="alert">{error.message}</p><Link href="/sales/quotations/issued">بازگشت</Link></main>;}throw error;}
  return <main className={orderTheme} dir="rtl"><header className={orderHero}><div><h1 className="text-2xl font-black">{r.invoice?"فاکتور نهایی فروش":"بررسی قبل از صدور فاکتور"}</h1><p>پیش‌فاکتور: {r.quoteNumber}</p>{r.invoice&&<p dir="ltr">{r.invoice.number}</p>}</div></header><div className="flex gap-2 flex-wrap"><Link href={`/sales/quotations/${id}`} className={orderButton}>بازگشت به پیش‌فاکتور</Link>{r.canPrint&&<Link href={`/sales/quotations/${id}/invoice/print`} target="_blank" rel="noopener noreferrer" prefetch={false} className={orderButton}>چاپ / PDF</Link>}</div><section className={`${orderPanel} grid gap-2`}><p>{r.doc.customerName} ({r.doc.cmd.customerCode})</p><DocumentLines lines={r.doc.lines} prices={r.doc.pricing.lines}/><div className="grid gap-2 rounded-xl bg-[var(--ord-subtle)] p-3 text-sm sm:grid-cols-3"><p>ناخالص: {money(r.doc.pricing.grossTotal)} ریال</p><p>تخفیف: {money(r.doc.pricing.discountTotal)} ریال</p><p>ارزش افزوده: {money(r.doc.pricing.vatAmount)} ریال</p><strong className="border-t border-[var(--ord-border)] pt-3 text-xl sm:col-span-3">مبلغ نهایی: {money(r.doc.pricing.total)} ریال</strong></div><p>{r.financialApproved?"شرایط مالی در حال حاضر تأیید شده است.":"تأیید مالی معتبر فعلی وجود ندارد."}</p>{r.converted&&<p>سفارش به کارتابل تولید ارسال شده است.</p>}{r.converted&&!r.financialApproved&&<p role="alert" className="rounded-xl border border-amber-500/50 p-3">هشدار مالی پس از ارسال؛ با حسابداری و تولید هماهنگ کنید. سفارش و رزروها خودکار لغو نمی‌شوند.</p>}{r.invoice&&<p>صدور فاکتور به معنی وصول کامل وجه نیست؛ ارسال به تولید تصمیم جداگانه است.</p>}</section>{r.orderId&&<Link className={orderButton} href={`/sales/orders?stage=ALL&id=${encodeURIComponent(r.orderId)}`}>مشاهده سفارش ارسال‌شده</Link>}{!r.releaseCompatible&&<p role="alert" className={orderPanel}>این سند با سقف ۱۰ محصول متمایز گردش تولید سازگار نیست؛ نیازمند تعیین تکلیف مستقل سند است.</p>}{r.canRelease&&<ReleaseForm id={id} revision={r.revision} version={r.version}/>}{r.canIssue&&<InvoiceForm id={id} revision={r.revision} version={r.version}/>}</main>;
}
export default function Page({params}:{params:Promise<{id:string}>}){return <Suspense fallback={<p>در حال دریافت سند…</p>}><Workspace params={params}/></Suspense>;}
