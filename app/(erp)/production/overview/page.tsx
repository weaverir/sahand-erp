import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import ProductionOverviewClient from "./production-overview-client";

export default async function ProductionOverviewPage() {
  const user = await requirePagePermission("production.work_order.view");
  const permission = await checkPermission({ userId: user.id, permission: "production.work_order.view" });
  if (!permission.allowed || !permission.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <ProductionOverviewClient />;
}
