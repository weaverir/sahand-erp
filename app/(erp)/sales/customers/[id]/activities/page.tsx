import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { activityTypes, activityOutcomes, parseActivityPage } from "@/modules/sales/customer-activity-policy";
import { readCustomerActivities } from "@/modules/sales/customer-activity-service";
import { orderButton, orderMuted, orderPanel, orderTheme } from "@/components/orders/order-ui";
import ActivityForm from "./activity-form";
const dateTime = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
const dateOnly = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "UTC" });
const number = new Intl.NumberFormat("fa-IR");
type Props = { params: Promise<{id:string}>; searchParams: Promise<Record<string, string | string[] | undefined>> };
async function Content({ params, searchParams }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  const { id } = await params;
  let data;
  try { data = await readCustomerActivities(user.id, id, parseActivityPage(await searchParams)); }
  catch (error) {
    if (error instanceof CustomerDirectoryError) {
      if (error.statusCode === 403) redirect("/forbidden");
      if (error.statusCode === 404 || error.statusCode === 400) notFound();
    }
    throw error;
  }
  const nowParts = new Intl.DateTimeFormat("en-GB", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Tehran" }).formatToParts(new Date());
  const part = (key: string) => nowParts.find(p => p.type === key)?.value ?? "";
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const timeNow = `${part("hour")}:${part("minute")}`;
  const href = `/sales/customers/${encodeURIComponent(id)}`;
  const requestId = randomUUID();
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div><p className={orderMuted}>Sahand CRM / ارتباطات</p><h1 className="text-2xl font-black [overflow-wrap:anywhere]">{data.customer.name}</h1><p className={orderMuted}>کد: <bdi>{data.customer.code}</bdi> · {data.customer.isActive ? "فعال" : "غیرفعال"}</p></div><Link href={href} className={orderButton}>بازگشت به پرونده</Link></header>
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div>{data.canCreate ? <ActivityForm key={requestId} id={id} requestId={requestId} today={today} timeNow={timeNow} canCreateFollowUp={data.canCreateFollowUp}/> : <section className={orderPanel}><h2 className="font-bold">مشاهده سوابق</h2><p className={orderMuted}>ثبت ارتباط جدید برای این مشتری در محدوده مجاز شما نیست یا مشتری غیرفعال است.</p></section>}</div>
      <section className={`${orderPanel} grid content-start gap-4`}><div><h2 className="text-lg font-bold">تاریخچه ارتباطات</h2><p className={orderMuted}>{number.format(data.count)} رویداد ثبت‌شده</p></div>
        {data.rows.length === 0 ? <p className="rounded-xl bg-[var(--ord-subtle)] p-4 text-sm">هنوز ارتباطی ثبت نشده است.</p> : <ol className="grid gap-3">{data.rows.map(row => <li key={row.id} className="grid gap-2 rounded-xl border border-[var(--ord-border)] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[var(--ord-subtle)] px-3 py-1 text-xs font-bold">{activityTypes[row.type]} · {activityOutcomes[row.outcome]}</span><time className={orderMuted} dateTime={row.occurredAt.toISOString()}>{dateTime.format(row.occurredAt)}</time></div><h3 className="font-bold [overflow-wrap:anywhere]">{row.subject}</h3><p className="whitespace-pre-wrap text-sm leading-7 [overflow-wrap:anywhere]">{row.notes}</p><p className={orderMuted}>ثبت‌کننده: {row.createdBy.fullName} · ثبت در {dateTime.format(row.createdAt)}</p>{row.followUpOn && <p className="rounded-lg bg-[var(--ord-subtle)] p-2 text-sm">تاریخ پیگیری: {dateOnly.format(row.followUpOn)}{row.followUp && <> · {row.followUp.status === "OPEN" ? "در کارتابل پیگیری" : row.followUp.status === "COMPLETED" ? "پیگیری تکمیل‌شده" : "پیگیری لغوشده"}</>}</p>}</li>)}</ol>}
        <nav aria-label="صفحه‌بندی تاریخچه" className="flex flex-wrap items-center justify-between gap-2">{data.page > 1 ? <Link className={orderButton} href={`${href}/activities?page=${data.page - 1}`}>قبلی</Link> : <span/>}<span className={orderMuted}>صفحه {number.format(data.page)} از {number.format(data.pageCount)}</span>{data.page < data.pageCount ? <Link className={orderButton} href={`${href}/activities?page=${data.page + 1}`}>بعدی</Link> : <span/>}</nav>
      </section>
    </div>
  </main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p>در حال دریافت ارتباطات مشتری…</p>}><Content {...props}/></Suspense>; }
