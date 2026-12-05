import {Suspense} from "react";
import Link from "next/link";
import {redirect} from "next/navigation";
import {requirePagePermission} from "@/modules/permissions/page-access";
import {STATEMENT_VIEW} from "@/modules/accounting/customer-statement-policy";
import {SettlementError} from "@/modules/accounting/quotation-settlement-policy";
import {listStatementCustomers} from "@/modules/accounting/customer-statement-service";
import {orderTheme,orderPanel,orderHero,orderButton,orderField,orderPrimary,orderMuted} from "@/components/orders/order-ui";
type Query=Promise<Record<string,string|string[]|undefined>>;
async function Workspace({searchParams}:{searchParams:Query}){
  const user=await requirePagePermission(STATEMENT_VIEW);
  let data:Awaited<ReturnType<typeof listStatementCustomers>>;
  try{data=await listStatementCustomers(user.id,await searchParams);}catch(e){if(e instanceof SettlementError){if(e.statusCode===403)redirect("/forbidden");return <p role="alert">{e.message} <Link href="/accounting/counterparties">بازگشت</Link></p>;}throw e;}
  const href=(page:number)=>`/accounting/counterparties?${new URLSearchParams({q:data.q,page:String(page)})}`;
  return <main dir="rtl" className={orderTheme}><header className={orderHero}><div><p className="text-xs text-blue-100">حسابداری / فروش</p><h1 className="text-2xl font-black">طرف حساب‌ها و صورتحساب مشتریان</h1><p className="mt-2 text-sm text-blue-100">سوابق فاکتورهای نهایی و آخرین وضعیت پرداخت همان اسناد؛ مشتریان غیرفعال نیز برای گزارش تاریخی در دسترس هستند.</p></div></header>
  <section className={`${orderPanel} grid gap-3`}><form method="get" className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"><label className="grid gap-1 text-sm font-bold">جستجوی طرف حساب<input name="q" className={orderField} defaultValue={data.q} maxLength={100} placeholder="نام، کد مشتری، کد ملی / شناسه ملی"/></label><button className={orderPrimary}>جستجو</button><Link className={orderButton} href="/accounting/counterparties">پاک کردن فیلتر</Link></form><p className={orderMuted}>{data.count.toLocaleString("fa-IR")} مشتری مطابق فیلتر</p>{data.rows.length===0&&<p>طرف حسابی مطابق فیلتر وجود ندارد.</p>}{data.rows.map(r=><article key={r.id} className="grid items-center gap-3 rounded-xl border border-[var(--ord-border)] p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><div><h2 className="font-bold break-words">{r.name}</h2><p className={orderMuted}>{r.isActive?"فعال":"غیرفعال — سوابق محفوظ"}</p></div><div className="text-sm break-all">کد: {r.code}<p className={orderMuted}>شناسه: {r.nationalId??"ثبت نشده"}</p></div><Link className={orderButton} href={`/accounting/counterparties/${encodeURIComponent(r.id)}`}>مشاهده صورتحساب</Link></article>)}<nav className="flex justify-center gap-3" aria-label="صفحه‌بندی">{data.page>1&&<Link className={orderButton} href={href(data.page-1)}>قبلی</Link>}<span>{data.page.toLocaleString("fa-IR")} / {data.pages.toLocaleString("fa-IR")}</span>{data.page<data.pages&&data.page<9999&&<Link className={orderButton} href={href(data.page+1)}>بعدی</Link>}</nav></section></main>;
}
export default function Page({searchParams}:{searchParams:Query}){return <Suspense fallback={<p>در حال دریافت طرف حساب‌ها…</p>}><Workspace searchParams={searchParams}/></Suspense>;}
