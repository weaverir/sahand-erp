import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { ORDER_BASE } from "@/modules/warehouse/purchase-order-policy";
import { isPurchaseOrderId } from "@/modules/warehouse/purchase-receipt-policy";
import ReceiptClient from "./receipt-client";
export default async function WarehouseReceiptsPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const user=await requirePagePermission("warehouse.goods_receipt.view");
  const [view,create,approve]=await Promise.all([
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.view"}),
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.create"}),
    checkPermission({userId:user.id,permission:"warehouse.goods_receipt.approve"}),
  ]);
  if(!view.allowed || !view.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  const orderGrants = await Promise.all(ORDER_BASE.map(permission=>checkPermission({userId:user.id,permission})));
  const canAccessOrders = orderGrants.every(g=>g.allowed && g.scopes.includes(DataScope.ALL));
  const initialId = (await searchParams).purchaseOrderRequestId;
  return <ReceiptClient actor={user.id} canAccessOrders={canAccessOrders} initialOrderId={canAccessOrders && isPurchaseOrderId(initialId) ? initialId : ""} canCreate={create.allowed && create.scopes.includes(DataScope.ALL)} canApprove={approve.allowed && approve.scopes.includes(DataScope.ALL)} />;
}
