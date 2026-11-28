import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";
import QualityAnalyticsClient from "./quality-analytics-client";
export default async function ProductionQualityAnalyticsPage() {
  const user = await requirePagePermission("production.work_order.view");
  const [view, approve] = await Promise.all([
    checkPermission({ userId: user.id, permission: "production.work_order.view" }),
    checkPermission({ userId: user.id, permission: "production.work_order.approve" }),
  ]);
  if (!view.allowed || !view.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <QualityAnalyticsClient currentUserId={user.id} canReview={approve.allowed && approve.scopes.includes(DataScope.ALL)} />;
}
