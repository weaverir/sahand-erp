import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import WarehouseReturnsClient from "./returns-client";
export default async function WarehouseProductionReturnsPage(){
  const user=await requirePagePermission("warehouse.stock.view");
  const [view,receive]=await Promise.all([
    checkPermission({userId:user.id,permission:"warehouse.stock.view"}),
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.approve"}),
  ]);
  if(!view.allowed||!view.scopes.includes(DataScope.ALL))redirect("/forbidden");
  return <WarehouseReturnsClient canReceive={receive.allowed&&receive.scopes.includes(DataScope.ALL)}/>;
}
