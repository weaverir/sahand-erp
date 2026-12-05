import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { readSalesSettlementStatus } from "@/modules/accounting/quotation-settlement-service";
import { SettlementError } from "@/modules/accounting/quotation-settlement-policy";
import { readQuotationDocument } from "@/modules/sales/quotation-document-service";
import { orderTheme, orderPanel, orderButton, orderHero } from "@/components/orders/order-ui";
import QuoteForm from "../form";
import IssueForm from "./issue-form";
import DocumentLines from "../document-lines";
const money=(value:string)=>new Intl.NumberFormat("fa-IR").format(BigInt(value));
async function Workspace({params}:{params:Promise<{id:string}>}) {
  const user=await requirePagePermission(QUOTE_VIEW);
  const {id}=await params;
  let doc:Awaited<ReturnType<typeof readQuotationDocument>>;
  try{doc=await readQuotationDocument(user.id,id);}catch(error){
    if(error instanceof QuotationError&&error.statusCode===403)redirect("/forbidden");
    if(error instanceof QuotationError)return <main dir="rtl" className={orderTheme}><p role="alert">{error.message}</p><Link className={orderButton} href="/sales/quotations">بازگشت</Link></main>;
    throw error;
  }
  let financialLabel="وضعیت مالی قابل احراز نیست.";
  if(doc.issuedAt&&(doc.status==="SENT"||doc.status==="CONVERTED")){
    try{const result=await readSalesSettlementStatus(user.id,id);financialLabel=result.status==="APPROVED"?"شرایط مالی تأیید شده است.":result.status==="PENDING"?"در انتظار تأیید حسابداری":"ارجاع شده به حسابداری؛ هنوز پرداخت ثبت نشده است.";}catch(error){if(!(error instanceof SettlementError))throw error;}
  }
  return <main dir="rtl" className={orderTheme}>
    <header className={orderHero}><div><h1 className="text-2xl font-black">{doc.issuedAt?"پیش‌فاکتور ارجاع‌شده به حسابداری":"پیش‌نویس پیش‌فاکتور"}</h1><p dir="ltr" className="mt-2 break-all text-sm">{doc.quoteNumber}</p></div></header>
    <div className="flex flex-wrap gap-2"><Link className={orderButton} href="/sales/quotations">پیش‌نویس‌ها</Link><Link className={orderButton} href="/sales/quotations/issued">اسناد صادرشده</Link>{doc.issuedAt&&<Link className={orderButton} href={`/sales/quotations/${id}/invoice`}>فاکتور نهایی</Link>}{doc.canPreview&&<Link className={orderButton} href={`/sales/quotations/${id}/preview`} target="_blank" rel="noopener noreferrer" prefetch={false}>چاپ پیش‌فاکتور قبل از ارجاع</Link>}{doc.canPrint&&<Link className={orderButton} href={`/sales/quotations/${id}/print`} target="_blank" rel="noopener noreferrer" prefetch={false}>نسخه چاپی / PDF</Link>}</div>
    <section className={`${orderPanel} grid gap-2`}><h2 className="font-black">نسخه ذخیره‌شده</h2><p>{doc.customerName} ({doc.cmd.customerCode})</p>{doc.issuedAt&&<p>تاریخ صدور: {new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Tehran"}).format(new Date(doc.issuedAt))}</p>}
      <DocumentLines lines={doc.lines} prices={doc.pricing.lines}/>
      <div className="grid gap-2 rounded-xl bg-[var(--ord-subtle)] p-3 text-sm sm:grid-cols-2 lg:grid-cols-4"><p>ناخالص: {money(doc.pricing.grossTotal)} ریال</p><p>تخفیف: {money(doc.pricing.discountTotal)} ریال</p><p>خالص: {money(doc.pricing.netTotal)} ریال</p><p>ارزش افزوده ({doc.pricing.vatRate}٪): {money(doc.pricing.vatAmount)} ریال</p><strong className="border-t border-[var(--ord-border)] pt-3 text-xl sm:col-span-2 lg:col-span-4">مبلغ نهایی: {money(doc.pricing.total)} ریال</strong></div>{doc.cmd.notes&&<p>{doc.cmd.notes}</p>}
      {doc.issuedAt&&<p className="text-sm">سند قفل شده است؛ تحویل به مشتری در سیستم ثبت نشده است. {financialLabel}</p>}
    </section>
    {!doc.releaseCompatible&&<p role="alert" className={orderPanel}>این سند با سقف ۱۰ محصول متمایز گردش تولید سازگار نیست. پیش‌نویس را اصلاح کنید؛ اگر قبلاً صادر شده، نیازمند تعیین تکلیف مستقل سند است.</p>}
    {doc.canEdit&&<details className={`${orderPanel} !p-0`}><summary className="cursor-pointer rounded-xl px-4 py-4 font-bold">ویرایش اقلام و اطلاعات پیش‌نویس</summary><div className="p-2 sm:p-3"><QuoteForm key={doc.revision} id={id} initial={doc.cmd} revision={doc.revision}/></div></details>}
    {doc.canIssue&&<IssueForm key={`issue-${doc.revision}`} id={id} revision={doc.revision}/>}
  </main>;
}
export default function Page({params}:{params:Promise<{id:string}>}) {return <Suspense fallback={<p>در حال دریافت سند…</p>}><Workspace params={params}/></Suspense>;}
