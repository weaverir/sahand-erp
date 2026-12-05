import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { requireCustomerEditor } from "@/modules/sales/customer-profile-service";
import { orderTheme, orderPanel, orderButton, orderMuted } from "@/components/orders/order-ui";
import CustomerForm from "../../customer-form";
type Props = { params: Promise<{ id: string }> };
async function Content({ params }: Props) {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  const { id } = await params;
  let customer;
  try { customer = await requireCustomerEditor(user.id, id); } catch (e) { if (e instanceof CustomerDirectoryError) { if (e.statusCode === 403) redirect("/forbidden"); if (e.statusCode === 404 || e.statusCode === 400) notFound(); } throw e; }
  if (!customer) notFound();
  const { updatedAt } = customer;
  const initial = { id: customer.id, code: customer.code, name: customer.name, nationalId: customer.nationalId,partyKind:customer.partyKind,economicCode:customer.economicCode,registrationNumber:customer.registrationNumber, phone: customer.phone, mobile: customer.mobile, email: customer.email, address: customer.address, postalCode: customer.postalCode, description: customer.description, paymentTermsDays: customer.paymentTermsDays, isActive: customer.isActive };
  return <main dir="rtl" className={orderTheme}><header className={`${orderPanel} flex flex-wrap items-center justify-between gap-3`}><div><p className={orderMuted}>Sahand CRM / مشتریان</p><h1 className="text-2xl font-black">ویرایش مشتری</h1></div><Link href={`/sales/customers/${encodeURIComponent(id)}`} className={orderButton}>پرونده مشتری</Link></header><CustomerForm initial={{ ...initial, updatedAt: updatedAt.toISOString() }}/></main>;
}
export default function Page(props: Props) { return <Suspense fallback={<p>در حال دریافت اطلاعات…</p>}><Content {...props}/></Suspense>; }
