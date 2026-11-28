import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import ProductionReturnsClient from "./returns-client";
export default async function ProductionReturnsPage() {
  const user=await requirePagePermission("production.work_order.view");
  const [view,approve]=await Promise.all([
    checkPermission({userId:user.id,permission:"production.work_order.view"}),
    checkPermission({userId:user.id,permission:"production.work_order.approve"}),
  ]);
  if(!view.allowed||!view.scopes.includes(DataScope.ALL))redirect("/forbidden");
  return <ProductionReturnsClient canRequest={approve.allowed&&approve.scopes.includes(DataScope.ALL)}/>;
}
