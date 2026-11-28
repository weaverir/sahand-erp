import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import WarehouseReadClient from "../warehouse-read-client";

export default async function WarehouseReservationsPage() {
  const user = await requirePagePermission("warehouse.stock.view");
  const permission = await checkPermission({ userId: user.id, permission: "warehouse.stock.view" });
  if (!permission.allowed || !permission.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <WarehouseReadClient initialView="reservations" />;
}
