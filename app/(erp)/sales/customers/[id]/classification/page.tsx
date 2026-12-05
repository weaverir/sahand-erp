import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Tags, UserRound } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { readCustomerClassification } from "@/modules/sales/customer-classification-service";
import { customerCatalogColorClasses } from "@/modules/sales/customer-classification-policy";
import { orderButton, orderMuted, orderPanel, orderTheme } from "@/components/orders/order-ui";
import ClassificationForm from "./classification-form";

type Props = { params: Promise<{ id: string }> };
const typeLabels: Record<string, string> = { UNSPECIFIED: "نامشخص", INDIVIDUAL: "حقیقی", COMPANY: "حقوقی" };

async function Content({ params }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  const { id } = await params;
  let data;
  try { data = await readCustomerClassification(user.id, id); }
  catch (error) {
    if (error instanceof CustomerDirectoryError) {
      if (error.statusCode === 403) redirect("/forbidden");
      if (error.statusCode === 404 || error.statusCode === 400) notFound();
    }
    throw error;
  }
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}>
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Tags size={24}/></span><div><p className={orderMuted}>Sahand CRM / طبقه‌بندی مشتری</p><h1 className="text-xl font-black">{data.customer.name}</h1><p className={orderMuted}>کد مشتری: <bdi>{data.customer.code}</bdi></p></div></div>
      <Link href={`/sales/customers/${encodeURIComponent(id)}`} className={orderButton}><UserRound size={16}/> پرونده مشتری</Link>
    </header>
    <section className={`${orderPanel} grid gap-3`}>
      <h2 className="font-bold">وضعیت فعلی طبقه‌بندی</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-[var(--ord-subtle)] p-3"><p className={orderMuted}>نوع مشتری</p><p className="mt-1 font-bold">{typeLabels[data.customerType]}</p></div>
        <div className="rounded-xl bg-[var(--ord-subtle)] p-3"><p className={orderMuted}>دسته اصلی</p><p className="mt-1 font-bold">{data.category?.name ?? "بدون دسته‌بندی"}{data.category && !data.category.isActive ? " · غیرفعال" : ""}</p></div>
      </div>
      <div><p className={orderMuted}>برچسب‌ها</p><div className="mt-2 flex flex-wrap gap-2">{data.assignedTags.length ? data.assignedTags.map(tag => <span key={tag.id} className={`rounded-full border px-3 py-1 text-xs ${customerCatalogColorClasses(tag.colorKey)}`}>{tag.name}{!tag.isActive ? " · غیرفعال" : ""}</span>) : <span className={orderMuted}>بدون برچسب</span>}</div></div>
    </section>
    {data.canEdit ? <ClassificationForm id={id} revision={data.revision} customerType={data.customerType} categoryId={data.categoryId} tagIds={data.tagIds} categories={data.categories} tags={data.tags}/> : <section className={`${orderPanel} text-sm leading-7`}><p>شما امکان مشاهده طبقه‌بندی این مشتری را دارید، اما مجوز تغییر نوع، دسته یا برچسب‌ها در محدوده دسترسی شما صادر نشده است.</p></section>}
  </main>;
}
export default function Page(props: Props) { return <Suspense fallback={<main dir="rtl" className={orderTheme}><p className={orderPanel}>در حال دریافت طبقه‌بندی مشتری…</p></main>}><Content {...props}/></Suspense>; }
