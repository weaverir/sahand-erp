import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import QualityTabsClient from "./quality-tabs-client";

export default async function WarehouseQualityPage() {
  const user = await requirePagePermission("warehouse.goods_receipt.view");
  const [view, approve] = await Promise.all([
    checkPermission({ userId: user.id, permission: "warehouse.goods_receipt.view" }),
    checkPermission({ userId: user.id, permission: "warehouse.goods_receipt.approve" }),
  ]);
  if (!view.allowed || !view.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <QualityTabsClient canDecide={approve.allowed && approve.scopes.includes(DataScope.ALL)} />;
}
