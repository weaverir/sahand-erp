import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Tags } from "lucide-react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { readCustomerClassificationCatalog } from "@/modules/sales/customer-classification-service";
import { orderButton, orderMuted, orderPanel, orderTheme } from "@/components/orders/order-ui";
import CatalogManager from "./catalog-manager";

async function Content() {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  let data;
  try { data = await readCustomerClassificationCatalog(user.id); }
  catch (error) { if (error instanceof CustomerDirectoryError && error.statusCode === 403) redirect("/forbidden"); throw error; }
  const categories = data.categories.map(item => ({ ...item, usageCount: item._count.classifications }));
  const tags = data.tags.map(item => ({ ...item, usageCount: item._count.assignments }));
  return <main dir="rtl" className={orderTheme}>
    <header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-2xl bg-[var(--ord-subtle)] text-[var(--ord-accent)]"><Tags size={24}/></span><div><p className={orderMuted}>Sahand CRM / تنظیمات طبقه‌بندی</p><h1 className="text-xl font-black">مدیریت دسته‌ها و برچسب‌ها</h1></div></div><Link href="/sales/customers" className={orderButton}>بازگشت به بانک مشتریان</Link></header>
    <section className={`${orderPanel} text-sm leading-7`}><p>این فهرست‌ها برای طبقه‌بندی مشتریان استفاده می‌شوند. غیرفعال کردن یک دسته یا برچسب، سوابق قبلی را حذف نمی‌کند؛ اما انتخاب جدید آن را متوقف می‌کند. حذف فیزیکی در این بخش وجود ندارد تا تاریخچه مشتریان حفظ شود.</p></section>
    <CatalogManager categories={categories} tags={tags}/>
  </main>;
}
export default function Page() { return <Suspense fallback={<main dir="rtl" className={orderTheme}><p className={orderPanel}>در حال دریافت فهرست طبقه‌بندی…</p></main>}><Content/></Suspense>; }
