import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarDays, CheckCircle2, Clock3, RefreshCw, ShieldCheck } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import {
  FOLLOW_UP_VIEW,
  FOLLOW_UP_STATUSES,
  followUpStatusLabels,
  parseFollowUpQuery,
  shiftJalaliMonth,
  getTehranTodayIso,
} from "@/modules/sales/customer-follow-up-policy";
import { readCustomerFollowUps } from "@/modules/sales/customer-follow-up-service";
import { orderButton, orderMuted, orderPanel, orderTheme } from "@/components/orders/order-ui";
import FollowUpControls from "./follow-up-controls";

const number = new Intl.NumberFormat("fa-IR");
const dateOnly = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeZone: "UTC" });
const dateTime = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tehran" });
const weekdays = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function hrefFor(query: { year: number; month: number; day?: string; status: string; page: number }, changes: Partial<{ year: number; month: number; day?: string; status: string; page: number }> = {}) {
  const value = { ...query, ...changes };
  const params = new URLSearchParams();
  params.set("jy", String(value.year));
  params.set("jm", String(value.month));
  if (value.day) params.set("day", value.day);
  if (value.status !== "ALL") params.set("status", value.status);
  if (value.page > 1) params.set("page", String(value.page));
  return `/sales/customers/follow-ups?${params.toString()}`;
}

export default async function CustomerFollowUpsPage({ searchParams }: Props) {
  const user = await requirePagePermission(FOLLOW_UP_VIEW);
  const query = parseFollowUpQuery(await searchParams);
  let data;
  try {
    data = await readCustomerFollowUps(user.id, query);
  } catch (error) {
    if (error instanceof CustomerDirectoryError) {
      if (error.statusCode === 403) redirect("/forbidden");
      if (error.statusCode === 400 || error.statusCode === 404) notFound();
    }
    throw error;
  }
  const previous = shiftJalaliMonth(query.year, query.month, -1);
  const next = shiftJalaliMonth(query.year, query.month, 1);
  const returnTo = hrefFor({ ...query, page: data.page });
  const dayCounts = new Map(data.dayCounts.map((row) => [row.day, row.count]));
  const today = getTehranTodayIso();
  const monthTitle = `${data.month.label} ${number.format(data.month.year)}`;
  const statusLabel = query.status === "ALL" ? "همه وضعیت‌ها" : followUpStatusLabels[query.status];

  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><CalendarDays size={25}/></span>
        <div className="min-w-0"><p className={orderMuted}>Sahand CRM / میز کار فروش</p><h1 className="text-2xl font-black">کارتابل پیگیری مشتریان</h1><p className={orderMuted}>پیگیری‌های ساخته‌شده از سوابق ارتباطات و مذاکرات</p></div>
      </div>
      <div className="flex flex-wrap gap-2"><Link className={orderButton} href="/sales/customers">بانک مشتریان</Link><Link className={orderButton} href="/sales/customers?status=ACTIVE">مشتریان فعال</Link></div>
    </header>

    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {[{label:"پیگیری‌های معوق",value:data.summary.overdue,icon:Clock3,accent:"text-rose-500"},{label:"موعد امروز",value:data.summary.today,icon:CalendarDays,accent:"text-amber-500"},{label:"هفت روز آینده",value:data.summary.upcoming,icon:RefreshCw,accent:"text-[var(--ord-accent)]"},{label:"تکمیل‌شده در ماه",value:data.summary.completed,icon:CheckCircle2,accent:"text-emerald-500"}].map((item) => <article key={item.label} className={`${orderPanel} grid gap-2`}><item.icon size={20} className={item.accent}/><strong className="text-3xl tabular-nums">{number.format(item.value)}</strong><span className={orderMuted}>{item.label}</span></article>)}
    </section>

    <section className={`${orderPanel} grid gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">تقویم پیگیری</h2><p className={orderMuted}>موعدها بر اساس تاریخ شمسی و روز تهران نمایش داده می‌شوند.</p></div><div className="flex items-center gap-2"><Link className={orderButton} href={hrefFor({ ...query, ...previous, day: undefined, page: 1 })}>ماه قبل</Link><strong className="min-w-32 text-center">{monthTitle}</strong><Link className={orderButton} href={hrefFor({ ...query, ...next, day: undefined, page: 1 })}>ماه بعد</Link></div></div>
      <div className="grid grid-cols-7 gap-1">{weekdays.map((day) => <div key={day} className="px-1 py-2 text-center text-xs font-semibold text-[var(--ord-muted)]">{day}</div>)}
        {Array.from({ length: data.month.startWeekday }, (_, index) => <div key={`blank-${index}`} aria-hidden="true"/>)}
        {data.month.days.map((day) => {
          const count = dayCounts.get(day.iso) ?? 0;
          const selected = query.day === day.iso;
          const isToday = today === day.iso;
          return <Link key={day.iso} href={hrefFor({ ...query, day: selected ? undefined : day.iso, page: 1 })} aria-current={selected ? "date" : undefined} className={`min-h-16 rounded-xl border p-2 text-center transition sm:min-h-20 ${selected ? "border-[var(--ord-accent)] bg-[var(--ord-subtle)]" : "border-[var(--ord-border)] hover:bg-[var(--ord-subtle)]"}`}>
            <span className={`mx-auto grid size-7 place-items-center rounded-full text-sm ${isToday ? "bg-[var(--ord-accent)] font-bold text-white" : ""}`}>{number.format(day.day)}</span>
            {count > 0 ? <span className="mt-1 block text-[10px] font-semibold text-[var(--ord-accent)] sm:text-xs">{number.format(count)} پیگیری</span> : <span className="mt-1 block text-[10px] text-[var(--ord-muted)]">—</span>}
          </Link>;
        })}
      </div>
      {query.day && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--ord-subtle)] p-3"><span className="text-sm">نمایش پیگیری‌های روز {dateOnly.format(new Date(`${query.day}T00:00:00.000Z`))}</span><Link className={orderButton} href={hrefFor({ ...query, day: undefined, page: 1 })}>نمایش کل ماه</Link></div>}
    </section>

    <section className={`${orderPanel} grid gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold">فهرست پیگیری‌ها</h2><p className={orderMuted}>{statusLabel} · {number.format(data.count)} مورد</p></div>
        <form method="get" className="flex flex-wrap items-center gap-2"><input type="hidden" name="jy" value={query.year}/><input type="hidden" name="jm" value={query.month}/>{query.day && <input type="hidden" name="day" value={query.day}/>}<label className="text-xs">وضعیت<select name="status" defaultValue={query.status} className="mr-2 rounded-lg border border-[var(--ord-border)] bg-[var(--ord-surface)] px-2 py-2 text-sm">{FOLLOW_UP_STATUSES.map((status) => <option key={status} value={status}>{status === "ALL" ? "همه" : followUpStatusLabels[status]}</option>)}</select></label><button className={orderButton}>اعمال فیلتر</button></form>
      </div>
      {data.rows.length === 0 ? <div className="rounded-xl bg-[var(--ord-subtle)] p-6 text-center"><ShieldCheck className="mx-auto mb-2 text-[var(--ord-muted)]"/><p className="font-semibold">برای این فیلتر پیگیری‌ای وجود ندارد.</p><p className={orderMuted}>با ثبت ارتباط و انتخاب نتیجه «نیازمند پیگیری»، مورد جدید به این کارتابل اضافه می‌شود.</p></div> : <div className="grid gap-3">{data.rows.map((row) => <article key={row.id} className="grid gap-3 rounded-2xl border border-[var(--ord-border)] p-4 lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
        <div className="grid content-start gap-2"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-3 py-1 text-xs font-bold ${row.status === "OPEN" ? "bg-amber-500/10 text-amber-600" : row.status === "COMPLETED" ? "bg-emerald-500/10 text-emerald-600" : "bg-slate-500/10 text-slate-500"}`}>{followUpStatusLabels[row.status]}</span><span className={orderMuted}>موعد: {dateOnly.format(row.dueOn)}</span></div><h3 className="text-base font-bold [overflow-wrap:anywhere]">{row.title}</h3><p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{row.notes}</p><div className="flex flex-wrap gap-x-3 gap-y-1 text-xs"><Link className="font-semibold text-[var(--ord-accent)]" href={`/sales/customers/${encodeURIComponent(row.customer.id)}`}>{row.customer.name} · {row.customer.code}</Link>{row.activityId && <Link className={orderMuted} href={`/sales/customers/${encodeURIComponent(row.customer.id)}/activities`}>مشاهده سابقه ارتباط</Link>}</div><p className={orderMuted}>مسئول پیگیری: {row.assignedTo.fullName} · ثبت‌کننده: {row.createdBy.fullName}</p>{row.events.length > 0 && <details className="text-xs"><summary className="cursor-pointer font-semibold">تاریخچه تغییرات ({number.format(row.events.length)} رویداد اخیر)</summary><ol className="mt-2 grid gap-2">{row.events.map((event) => <li key={event.id} className="border-r-2 border-[var(--ord-border)] pr-2"><strong>{event.action === "CREATE" ? "ایجاد" : event.action === "RESCHEDULE" ? "تغییر موعد" : event.action === "COMPLETE" ? "تکمیل" : "لغو"}</strong> · {event.actor.fullName}<p>{event.note}</p><time>{dateTime.format(event.createdAt)}</time></li>)}</ol></details>}</div>
        <div className="grid content-start gap-2">{row.canUpdate && row.status === "OPEN" ? <FollowUpControls id={row.id} version={row.version} dueOn={row.dueOn.toISOString().slice(0, 10)} today={today} returnTo={returnTo}/> : <p className={orderMuted}>{row.status === "OPEN" ? "این مورد فقط قابل مشاهده است." : "این پیگیری بسته شده و فقط سابقه آن قابل مشاهده است."}</p>}</div>
      </article>)}</div>}
      <nav aria-label="صفحه‌بندی پیگیری‌ها" className="flex items-center justify-between gap-3 border-t border-[var(--ord-border)] pt-3"><Link className={orderButton} aria-disabled={data.page <= 1} href={data.page > 1 ? hrefFor({ ...query, page: data.page - 1 }) : "#"} tabIndex={data.page <= 1 ? -1 : undefined}>قبلی</Link><span className={orderMuted}>صفحه {number.format(data.page)} از {number.format(data.pageCount)}</span><Link className={orderButton} aria-disabled={data.page >= data.pageCount} href={data.page < data.pageCount ? hrefFor({ ...query, page: data.page + 1 }) : "#"} tabIndex={data.page >= data.pageCount ? -1 : undefined}>بعدی</Link></nav>
    </section>
  </main>;
}
