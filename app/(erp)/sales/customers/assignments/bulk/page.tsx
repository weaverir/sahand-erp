import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Users } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { readBulkAssignmentWorkspace } from "@/modules/sales/customer-bulk-assignment-service";
import { bulkAssignmentHref, parseBulkAssignmentQuery } from "@/modules/sales/customer-bulk-assignment-policy";
import { orderButton, orderMuted, orderPanel, orderTheme, orderField } from "@/components/orders/order-ui";
import BulkAssignmentForm from "./bulk-assignment-form";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const number = new Intl.NumberFormat("fa-IR");

function ErrorPanel({ message }: { message: string }) {
  return <main dir="rtl" className={orderTheme}><section role="alert" className={orderPanel}><h1 className="text-lg font-bold">توزیع گروهی مشتریان</h1><p className="mt-2 text-sm">{message}</p><Link href="/sales/customers" className={`${orderButton} mt-4`}>بازگشت به بانک مشتریان</Link></section></main>;
}

async function Content({ searchParams }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  let query;
  try { query = parseBulkAssignmentQuery(await searchParams); }
  catch (error) { if (error instanceof CustomerDirectoryError) return <ErrorPanel message={error.message}/>; throw error; }
  let data;
  try { data = await readBulkAssignmentWorkspace(user.id, query); }
  catch (error) {
    if (error instanceof CustomerDirectoryError && error.statusCode === 403) redirect("/forbidden");
    if (error instanceof CustomerDirectoryError) return <ErrorPanel message={error.message}/>;
    throw error;
  }
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Users size={27}/></span><div><p className={orderMuted}>Sahand CRM / مدیریت مشتریان</p><h1 className="text-2xl font-black">توزیع گروهی مشتریان</h1><p className={orderMuted}>اختصاص مشتریان فعال بدون مسئول به کارشناسان واجد شرایط</p></div></div>
      <Link href="/sales/customers" className={orderButton}>بانک مشتریان</Link>
    </header>
    <section className="grid gap-3 sm:grid-cols-2">
      <article className={orderPanel}><p className={orderMuted}>مشتریان فعال بدون مسئول</p><p className="mt-2 text-3xl font-black tabular-nums">{number.format(data.total)}</p></article>
      <article className={orderPanel}><p className={orderMuted}>کارشناسان واجد شرایط</p><p className="mt-2 text-3xl font-black tabular-nums">{number.format(data.owners.length)}</p></article>
    </section>
    <section className={`${orderPanel} grid gap-3`}>
      <div><h2 className="font-bold">جست‌وجوی مشتریان بدون مسئول</h2><p className={orderMuted}>جست‌وجو فقط در بین مشتریان فعال و بدون مسئول انجام می‌شود.</p></div>
      <form method="get" action="/sales/customers/assignments/bulk" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="grid gap-1 text-xs font-medium">نام، کد یا شماره تماس<input className={orderField} name="q" maxLength={100} defaultValue={query.q} placeholder="جست‌وجوی مشتری"/></label>
        <button type="submit" className={orderButton}>جست‌وجو</button>
      </form>
      <BulkAssignmentForm rows={data.rows} owners={data.owners}/>
      <nav aria-label="صفحه‌بندی مشتریان بدون مسئول" className="flex flex-wrap items-center justify-between gap-2">
        {data.page > 1 ? <Link href={bulkAssignmentHref(query, data.page - 1)} className={orderButton}><ArrowRight size={16}/> قبلی</Link> : <span/>}
        <span className={orderMuted}>صفحه {number.format(data.page)} از {number.format(data.pageCount)}</span>
        {data.page < data.pageCount ? <Link href={bulkAssignmentHref(query, data.page + 1)} className={orderButton}>بعدی <ArrowLeft size={16}/></Link> : <span/>}
      </nav>
    </section>
    <p className={`${orderPanel} text-sm leading-7`}>هر عملیات در یک تراکنش اتمیک انجام می‌شود. اگر مسئولیت یکی از مشتریان از زمان نمایش صفحه تغییر کرده باشد، کل عملیات رد می‌شود و هیچ مشتری‌ای به‌صورت ناقص تخصیص داده نخواهد شد. سوابق هر مشتری جداگانه در AuditLog ثبت می‌شود.</p>
  </main>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<main dir="rtl" className={orderTheme}><p className={orderPanel}>در حال دریافت فهرست مشتریان…</p></main>}><Content {...props}/></Suspense>;
}
