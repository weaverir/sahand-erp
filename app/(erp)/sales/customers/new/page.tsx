import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { requireCustomerEditor } from "@/modules/sales/customer-profile-service";
import { orderTheme, orderPanel, orderButton, orderMuted } from "@/components/orders/order-ui";
import CustomerForm from "../customer-form";
async function Content() {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try { await requireCustomerEditor(user.id); } catch (e) { if (e instanceof CustomerDirectoryError && e.statusCode === 403) redirect("/forbidden"); throw e; }
  return <main dir="rtl" className={orderTheme}><header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div><p className={orderMuted}>Sahand CRM / مشتریان</p><h1 className="text-2xl font-black">ثبت مشتری جدید</h1></div><Link href="/sales/customers" className={orderButton}>بانک مشتریان</Link></header><CustomerForm/></main>;
}
export default function Page() { return <Suspense fallback={<p>در حال دریافت اطلاعات…</p>}><Content/></Suspense>; }
