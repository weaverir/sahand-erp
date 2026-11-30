import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Search, Users, UserCheck, Building2 } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { customerCreateAllowed } from "@/modules/sales/customer-profile-service";
import { readCustomerDirectory } from "@/modules/sales/customer-directory-service";
import { CUSTOMER_VIEW, CustomerDirectoryError, customerDirectoryHref, parseCustomerDirectoryQuery } from "@/modules/sales/customer-directory-policy";
import { orderTheme, orderPanel, orderMuted, orderButton, orderField, orderPrimary } from "@/components/orders/order-ui";

const number = new Intl.NumberFormat("fa-IR");
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function Message({ children }: { children: string }) {
  return <main dir="rtl" className={orderTheme}><section role="alert" className={orderPanel}>
    <h1 className="text-lg font-bold">بانک مشتریان</h1><p className="mt-2 text-sm">{children}</p>
    <Link href="/sales/customers" className={`${orderButton} mt-4`}>تلاش مجدد</Link>
  </section></main>;
}

async function Directory({ searchParams }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  let query;
  try { query = parseCustomerDirectoryQuery(await searchParams); }
  catch (error) {
    if (error instanceof CustomerDirectoryError) return <Message>{error.message}</Message>;
    throw error;
  }
  let data;
  let canCreate = false;
  try { data = await readCustomerDirectory(user.id, query); canCreate = await customerCreateAllowed(user.id); }
  catch (error) {
    if (error instanceof CustomerDirectoryError && error.statusCode === 403) redirect("/forbidden");
    return <Message>خواندن اطلاعات مشتریان ناموفق بود. دوباره تلاش کنید.</Message>;
  }
  const cards = [
    { label: "کل مشتریان ثبت‌شده", value: data.active + data.inactive, Icon: Users },
    { label: "مشتریان فعال", value: data.active, Icon: UserCheck },
    { label: "مشتریان غیرفعال", value: data.inactive, Icon: Building2 },
  ];
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-4`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Users size={27} aria-hidden="true"/></span>
        <div className="min-w-0"><p className={orderMuted}>Sahand CRM / فروش</p><h1 className="text-2xl font-black">بانک مشتریان</h1><p className={orderMuted}>مرجع یکپارچه اطلاعات مشتریان شرکت</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-[var(--ord-border)] px-3 py-1 text-xs text-[var(--ord-muted)]">نمای سراسری</span>{canCreate && <Link href="/sales/customers/new" className={orderPrimary}>ثبت مشتری جدید</Link>}</div>
    </header>
    <section aria-label="شاخص‌های بانک مشتریان" className="grid gap-3 sm:grid-cols-3">
      {cards.map(({label,value,Icon}) => <article key={label} className={`${orderPanel} flex items-start justify-between gap-3`}>
        <div><p className={orderMuted}>{label}</p><p className="mt-2 text-3xl font-black tabular-nums">{number.format(value)}</p></div>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Icon size={20} aria-hidden="true"/></span>
      </article>)}
    </section>
    <section className={`${orderPanel} grid gap-4`} aria-label="فهرست مشتریان">
      <div><h2 className="font-bold">فهرست مشتریان</h2><p className={orderMuted}>فعال بودن بر اساس وضعیت ثبت‌شده مشتری است، نه سابقه خرید یا ارتباط.</p></div>
      <form action="/sales/customers" method="get" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(140px,auto)_auto] sm:items-end">
        <label className="grid gap-1 text-xs font-medium">جست‌وجو<input name="q" className={orderField} defaultValue={query.q} maxLength={100} placeholder="نام، کد یا شماره تماس"/></label>
        <label className="grid gap-1 text-xs font-medium">وضعیت<select name="status" className={orderField} defaultValue={query.status}><option value="ALL">همه مشتریان</option><option value="ACTIVE">فعال</option><option value="INACTIVE">غیرفعال</option></select></label>
        <button type="submit" className={orderPrimary}><Search size={17} aria-hidden="true"/> جست‌وجو</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className={orderMuted}>{number.format(data.matching)} نتیجه</p>{(query.q || query.status !== "ALL") && <Link className={orderButton} href="/sales/customers">حذف فیلترها</Link>}</div>
      {data.rows.length === 0 ? <p className="rounded-xl bg-[var(--ord-subtle)] p-5 text-center text-sm">مشتری مطابق این فیلتر پیدا نشد.</p> : <div className="overflow-x-auto rounded-xl border border-[var(--ord-border)]">
        <table className="w-full min-w-[540px] text-right text-sm"><thead className="bg-[var(--ord-subtle)] text-xs text-[var(--ord-muted)]"><tr><th scope="col" className="p-3">مشتری</th><th scope="col" className="p-3">کد</th><th scope="col" className="p-3">شماره تماس</th><th scope="col" className="p-3">وضعیت</th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.id} className="border-t border-[var(--ord-border)] hover:bg-[var(--ord-subtle)]"><td className="max-w-[360px] p-3 font-semibold [overflow-wrap:anywhere]"><Link className="text-[var(--ord-accent)] hover:underline" href={`/sales/customers/${encodeURIComponent(row.id)}`}>{row.name}</Link></td><td className="p-3"><bdi>{row.code}</bdi></td><td className="p-3"><bdi>{row.mobile || row.phone || "—"}</bdi></td><td className="p-3"><span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${row.isActive ? "bg-emerald-100 text-emerald-800 group-data-[theme=dark]/theme:bg-emerald-400/15 group-data-[theme=dark]/theme:text-emerald-200" : "bg-[var(--ord-subtle)] text-[var(--ord-muted)]"}`}>{row.isActive ? "فعال" : "غیرفعال"}</span></td></tr>)}</tbody>
        </table></div>}
      <nav aria-label="صفحه‌بندی مشتریان" className="flex flex-wrap items-center justify-between gap-2">
        {data.page > 1 ? <Link href={customerDirectoryHref(query, data.page - 1)} className={orderButton}><ArrowRight size={16} aria-hidden="true"/> قبلی</Link> : <span/>}
        <span className={orderMuted}>صفحه {number.format(data.page)} از {number.format(data.pageCount)}</span>
        {data.page < data.pageCount ? <Link href={customerDirectoryHref(query, data.page + 1)} className={orderButton}>بعدی <ArrowLeft size={16} aria-hidden="true"/></Link> : <span/>}
      </nav>
    </section>
  </main>;
}

export default function Page(props: Props) {
  return <Suspense fallback={<main dir="rtl" className={orderTheme}><p className={orderPanel}>در حال دریافت اطلاعات مشتریان…</p></main>}><Directory {...props}/></Suspense>;
}
