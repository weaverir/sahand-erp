import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { OPPORTUNITY_VIEW } from "@/modules/sales/customer-opportunity-policy";
import { CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { readOpportunityEditor } from "@/modules/sales/customer-opportunity-service";
import { orderTheme, orderButton } from "@/components/orders/order-ui";
import OpportunityForm from "../../../../opportunities/opportunity-form";
async function Content({params}: {params: Promise<{id:string; opportunityId:string}>}) {
  const user = await requirePagePermission(OPPORTUNITY_VIEW); const {id,opportunityId} = await params;
  let data; try { data = await readOpportunityEditor(user.id,id,opportunityId); } catch (e) { if(e instanceof CustomerDirectoryError) { if(e.statusCode===403) redirect("/forbidden"); if([400,404,409].includes(e.statusCode)) notFound(); } throw e; }
  const r=data.row;
  return <main className={orderTheme} dir="rtl"><Link className={orderButton} href={`/sales/customers/${encodeURIComponent(id)}/opportunities`}>بازگشت به فرصت‌ها</Link><h1 className="text-xl font-bold">{r.customer.name}</h1><OpportunityForm customerId={id} canLink={data.canLink} initial={{id:r.id,title:r.title,notes:r.notes,amount:r.estimatedAmount.toFixed(0),probability:r.probability,expectedOn:r.expectedOn?.toISOString().slice(0,10)??"",stage:r.stage,version:r.version}}/></main>;
}
export default function Page(props: Parameters<typeof Content>[0]) { return <Suspense fallback={<p>در حال دریافت فرصت…</p>}><Content {...props}/></Suspense>; }
