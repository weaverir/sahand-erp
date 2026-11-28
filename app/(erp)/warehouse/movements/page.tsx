import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import WarehouseMovementsClient from "./warehouse-movements-client";

export default async function WarehouseMovementsPage() {
  const user = await requirePagePermission("warehouse.stock.view");
  const access = await checkPermission({ userId: user.id, permission: "warehouse.stock.view" });
  if (!access.allowed || !access.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <WarehouseMovementsClient />;
}
