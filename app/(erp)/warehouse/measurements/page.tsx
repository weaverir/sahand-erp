import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import StockMeasurementsClient from "./measurements-client";

export default async function StockMeasurementsPage(){
  const user=await requirePagePermission("warehouse.stock.view");
  const [view,create,approve]=await Promise.all([
    checkPermission({userId:user.id,permission:"warehouse.stock.view"}),
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.create"}),
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.approve"}),
  ]);
  if(!view.allowed||!view.scopes.includes(DataScope.ALL))redirect("/forbidden");
  return <StockMeasurementsClient canCreate={create.allowed&&create.scopes.includes(DataScope.ALL)} canApprove={approve.allowed&&approve.scopes.includes(DataScope.ALL)}/>;
}
