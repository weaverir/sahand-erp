import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import IssuePlanClient from "./issue-plan-client";
export default async function WarehouseIssuePlanPage(){
  const user=await requirePagePermission("warehouse.stock.view");
  const [stock,production]=await Promise.all([
    checkPermission({userId:user.id,permission:"warehouse.stock.view"}),
    checkPermission({userId:user.id,permission:"production.work_order.view"}),
  ]);
  if(!stock.allowed||!stock.scopes.includes(DataScope.ALL)||!production.allowed||!production.scopes.includes(DataScope.ALL))redirect("/forbidden");
  return <IssuePlanClient/>;
}
