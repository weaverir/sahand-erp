import { Suspense } from "react";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { QUOTE_VIEW, QuotationError } from "@/modules/sales/quotation-pricing-policy";
import { readQuotationDrafts } from "@/modules/sales/quotation-draft-service";
import { orderTheme, orderPanel, orderButton } from "@/components/orders/order-ui";
import QuoteForm from "../form";
async function Workspace(){
  const user=await requirePagePermission(QUOTE_VIEW);
  let result:Awaited<ReturnType<typeof readQuotationDrafts>>;
  try{result=await readQuotationDrafts(user.id,1);}catch(error){if(error instanceof QuotationError&&error.statusCode===403)redirect("/forbidden");throw error;}
  if(!result.writable)redirect("/forbidden");
  const id=randomUUID();
  return <main dir="rtl" className={orderTheme}><header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div><h1 className="text-xl font-black">پیش‌فاکتور جدید</h1><p className="mt-1 text-sm text-[var(--ord-muted)]">ثبت پیش‌نویس ← چاپ برای مشتری ← ارجاع به حسابداری</p></div><Link href="/sales/quotations" className={orderButton}>بازگشت به فهرست</Link></header><QuoteForm key={id} id={id}/></main>;
}
export default function Page(){return <Suspense fallback={<p>در حال بررسی مجوز ثبت…</p>}><Workspace/></Suspense>;}
