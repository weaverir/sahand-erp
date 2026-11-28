import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";
import MaterialKitsClient from "./material-kits-client";
export default async function MaterialKitsPage(){
  const user=await requirePagePermission("warehouse.stock.view");
  const keys=["warehouse.stock.view","production.work_order.view","warehouse.goods_receipt.create","warehouse.goods_receipt.approve"] as const;
  const [view,production,create,approve]=await Promise.all(keys.map(permission=>checkPermission({userId:user.id,permission})));
  if(!view.allowed||!view.scopes.includes(DataScope.ALL)||!production.allowed||!production.scopes.includes(DataScope.ALL))redirect("/forbidden");
  return <MaterialKitsClient canPrepare={create.allowed&&create.scopes.includes(DataScope.ALL)} canIssue={approve.allowed&&approve.scopes.includes(DataScope.ALL)} />;
}
