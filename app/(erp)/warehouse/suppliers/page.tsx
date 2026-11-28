import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import SuppliersClient from "./suppliers-client";

export default async function SuppliersPage() {
  // Existing global receipt-creation permission is reused until a dedicated supplier RBAC policy is rolled out.
  const user = await requirePagePermission("warehouse.goods_receipt.create");
  const permission = await checkPermission({ userId: user.id, permission: "warehouse.goods_receipt.create" });
  if (!permission.allowed || !permission.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <SuppliersClient/>;
}
