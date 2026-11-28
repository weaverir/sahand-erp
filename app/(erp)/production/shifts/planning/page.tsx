import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import PlanningClient from "./planning-client";
export default async function PlanningPage() {
  const user=await requirePagePermission("production.work_order.view");
  const [view,manage,approve]=await Promise.all([
    checkPermission({userId:user.id,permission:"production.work_order.view"}),
    checkPermission({userId:user.id,permission:"production.work_order.create"}),
    checkPermission({userId:user.id,permission:"production.work_order.approve"}),
  ]);
  if(!view.allowed||!view.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <PlanningClient canManage={manage.allowed&&manage.scopes.includes(DataScope.ALL)} canApprove={approve.allowed&&approve.scopes.includes(DataScope.ALL)}/>;
}
