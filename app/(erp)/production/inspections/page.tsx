import { redirect } from "next/navigation";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import InspectionClient from "./inspection-client";
export default async function InspectionPage(){
 const user=await requirePagePermission("production.work_order.view");
 const [view,plan,inspect]=await Promise.all(["production.work_order.view","production.quality.plan.approve","production.quality.approve"].map(permission=>checkPermission({userId:user.id,permission})));
 const global=(p:typeof view)=>p.allowed&&p.scopes.includes("ALL");
 if(!global(view)||(!global(plan)&&!global(inspect)))redirect("/forbidden");
 return <InspectionClient canPlan={global(plan)} canInspect={global(inspect)}/>;
}
