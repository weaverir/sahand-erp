import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight, Search, Users, UserCheck, Building2, Tags, SlidersHorizontal } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { customerCreateAllowed } from "@/modules/sales/customer-profile-service";
import { customerAssignmentAllowed } from "@/modules/sales/customer-assignment-service";
import { readCustomerDirectory } from "@/modules/sales/customer-directory-service";
import { readCustomerClassificationOptions } from "@/modules/sales/customer-classification-service";
import { customerCatalogColorClasses } from "@/modules/sales/customer-classification-policy";
import { CUSTOMER_VIEW, CustomerDirectoryError, customerDirectoryHref, parseCustomerDirectoryQuery } from "@/modules/sales/customer-directory-policy";
import { orderTheme, orderPanel, orderMuted, orderButton, orderField, orderPrimary } from "@/components/orders/order-ui";

const number = new Intl.NumberFormat("fa-IR");
const customerTypeLabels: Record<string, string> = { UNSPECIFIED: "نامشخص", INDIVIDUAL: "حقیقی", COMPANY: "حقوقی" };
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
  let options;
  let canCreate = false;
  let canAssign = false;
  try {
    [data, options, canCreate, canAssign] = await Promise.all([
      readCustomerDirectory(user.id, query),
      readCustomerClassificationOptions(user.id),
      customerCreateAllowed(user.id),
      customerAssignmentAllowed(user.id),
    ]);
  }
  catch (error) {
    if (error instanceof CustomerDirectoryError && error.statusCode === 403) redirect("/forbidden");
    return <Message>خواندن اطلاعات مشتریان ناموفق بود. دوباره تلاش کنید.</Message>;
  }
  const cards = [
    { label: "کل مشتریان در محدوده دسترسی", value: data.active + data.inactive, Icon: Users },
    { label: "مشتریان فعال در محدوده دسترسی", value: data.active, Icon: UserCheck },
    { label: "مشتریان غیرفعال در محدوده دسترسی", value: data.inactive, Icon: Building2 },
  ];
  const assignmentOptions = [
    { value: "ALL", label: data.capabilities.global ? "همه مشتریان" : "همه مشتریان قابل دسترس", visible: true },
    { value: "OWN", label: "مشتریان تحت مسئولیت من", visible: data.capabilities.own },
    { value: "SHARED", label: "به اشتراک گذاشته‌شده با من", visible: data.capabilities.shared },
    { value: "UNASSIGNED", label: "مشتریان بدون مسئول", visible: data.capabilities.unassigned },
  ].filter((option) => option.visible);
  const hasFilters = Boolean(query.q || query.status !== "ALL" || query.assignment !== "ALL" || query.customerType || query.categoryId || query.tagId || query.noPurchaseDays);
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-4`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Users size={27} aria-hidden="true"/></span>
        <div className="min-w-0"><p className={orderMuted}>Sahand CRM / فروش</p><h1 className="text-2xl font-black">بانک مشتریان</h1><p className={orderMuted}>مرجع یکپارچه اطلاعات و طبقه‌بندی مشتریان شرکت</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full border border-[var(--ord-border)] px-3 py-1 text-xs text-[var(--ord-muted)]">{data.capabilities.label}</span>
        {options.canManageCatalog && <Link href="/sales/customers/classification/catalog" className={orderButton}><Tags size={16}/> مدیریت دسته‌ها و برچسب‌ها</Link>}
        {canAssign && <Link href="/sales/customers/assignments/bulk" className={orderButton}>توزیع گروهی مشتریان</Link>}
        {canCreate && <Link href="/sales/customers/new" className={orderPrimary}>ثبت مشتری جدید</Link>}
      </div>
    </header>
    <section aria-label="شاخص‌های بانک مشتریان" className="grid gap-3 sm:grid-cols-3">
      {cards.map(({label,value,Icon}) => <article key={label} className={`${orderPanel} flex items-start justify-between gap-3`}>
        <div><p className={orderMuted}>{label}</p><p className="mt-2 text-3xl font-black tabular-nums">{number.format(value)}</p></div>
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Icon size={20} aria-hidden="true"/></span>
      </article>)}
    </section>
    <section className={`${orderPanel} grid gap-4`} aria-label="فهرست مشتریان">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold">فهرست مشتریان</h2><p className={orderMuted}>تمام شمارنده‌ها و نتایج بر اساس محدوده دسترسی کاربر محاسبه می‌شوند.</p></div><SlidersHorizontal size={19} className="text-[var(--ord-muted)]"/></div>
      <form action="/sales/customers" method="get" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid gap-1 text-xs font-medium">جست‌وجو<input name="q" className={orderField} defaultValue={query.q} maxLength={100} placeholder="نام، کد یا شماره تماس"/></label>
        <label className="grid gap-1 text-xs font-medium">وضعیت<select name="status" className={orderField} defaultValue={query.status}><option value="ALL">همه وضعیت‌ها</option><option value="ACTIVE">فعال</option><option value="INACTIVE">غیرفعال</option></select></label>
        {data.capabilities.canFilterAssignment && <label className="grid gap-1 text-xs font-medium">محدوده مشتری<select name="assignment" className={orderField} defaultValue={query.assignment}>{assignmentOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
        <label className="grid gap-1 text-xs font-medium">نوع مشتری<select name="customerType" className={orderField} defaultValue={query.customerType ?? ""}><option value="">همه انواع</option><option value="UNSPECIFIED">نامشخص</option><option value="INDIVIDUAL">حقیقی</option><option value="COMPANY">حقوقی</option></select></label>
        <label className="grid gap-1 text-xs font-medium">دسته‌بندی<select name="categoryId" className={orderField} defaultValue={query.categoryId ?? ""}><option value="">همه دسته‌ها</option>{options.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-medium">برچسب<select name="tagId" className={orderField} defaultValue={query.tagId ?? ""}><option value="">همه برچسب‌ها</option>{options.tags.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}</select></label>
        {options.canUseDormancy && <label className="grid gap-1 text-xs font-medium">آخرین سفارش<select name="noPurchaseDays" className={orderField} defaultValue={query.noPurchaseDays ? String(query.noPurchaseDays) : ""}><option value="">بدون فیلتر زمانی</option><option value="30">بدون سفارش معتبر در ۳۰ روز گذشته</option><option value="60">بدون سفارش معتبر در ۶۰ روز گذشته</option><option value="90">بدون سفارش معتبر در ۹۰ روز گذشته</option><option value="180">بدون سفارش معتبر در ۱۸۰ روز گذشته</option><option value="365">بدون سفارش معتبر در یک سال گذشته</option><option value="730">بدون سفارش معتبر در دو سال گذشته</option></select></label>}
        <div className="flex items-end gap-2"><button type="submit" className={orderPrimary}><Search size={17} aria-hidden="true"/> جست‌وجو</button>{hasFilters && <Link className={orderButton} href="/sales/customers">پاک‌کردن</Link>}</div>
      </form>
      {query.noPurchaseDays && <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-6">این فیلتر فقط سفارش‌های معتبر ثبت‌شده را بررسی می‌کند؛ پیش‌نویس و سفارش لغوشده در محاسبه لحاظ نمی‌شوند. این شاخص جایگزین تاریخچه تماس و تعاملات CRM نیست.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><p className={orderMuted}>{number.format(data.matching)} نتیجه</p></div>
      {data.rows.length === 0 ? <p className="rounded-xl bg-[var(--ord-subtle)] p-5 text-center text-sm">مشتری مطابق این فیلتر پیدا نشد.</p> : <div className="overflow-x-auto rounded-xl border border-[var(--ord-border)]">
        <table className="w-full min-w-[780px] text-right text-sm"><thead className="bg-[var(--ord-subtle)] text-xs text-[var(--ord-muted)]"><tr><th scope="col" className="p-3">مشتری</th><th scope="col" className="p-3">کد</th><th scope="col" className="p-3">تماس</th><th scope="col" className="p-3">نوع</th><th scope="col" className="p-3">دسته</th><th scope="col" className="p-3">برچسب‌ها</th><th scope="col" className="p-3">وضعیت</th></tr></thead>
          <tbody>{data.rows.map(row => {
            const classification = row.crmClassification;
            const tags = classification?.tags.map((entry) => entry.tag) ?? [];
            return <tr key={row.id} className="border-t border-[var(--ord-border)] hover:bg-[var(--ord-subtle)]">
              <td className="max-w-[280px] p-3 font-semibold [overflow-wrap:anywhere]"><Link className="text-[var(--ord-accent)] hover:underline" href={`/sales/customers/${encodeURIComponent(row.id)}`}>{row.name}</Link></td>
              <td className="p-3"><bdi>{row.code}</bdi></td>
              <td className="p-3"><bdi>{row.mobile || row.phone || "—"}</bdi></td>
              <td className="p-3">{customerTypeLabels[classification?.customerType ?? "UNSPECIFIED"]}</td>
              <td className="p-3">{classification?.category ? <span className={`inline-flex rounded-full border px-2 py-1 text-xs ${customerCatalogColorClasses(classification.category.colorKey)}`}>{classification.category.name}{!classification.category.isActive ? " · غیرفعال" : ""}</span> : "—"}</td>
              <td className="max-w-[220px] p-3"><div className="flex flex-wrap gap-1">{tags.slice(0, 3).map(tag => <span key={tag.id} className={`rounded-full border px-2 py-1 text-[11px] ${customerCatalogColorClasses(tag.colorKey)}`}>{tag.name}</span>)}{tags.length > 3 && <span className={orderMuted}>+{number.format(tags.length - 3)}</span>}{tags.length === 0 && "—"}</div></td>
              <td className="p-3"><span className={`inline-flex rounded-full px-2 py-1 text-xs font-semibold ${row.isActive ? "bg-emerald-100 text-emerald-800 group-data-[theme=dark]/theme:bg-emerald-400/15 group-data-[theme=dark]/theme:text-emerald-200" : "bg-[var(--ord-subtle)] text-[var(--ord-muted)]"}`}>{row.isActive ? "فعال" : "غیرفعال"}</span></td>
            </tr>;
          })}</tbody>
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
