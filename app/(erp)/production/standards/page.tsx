import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import OperationStandardsClient from "./operation-standards-client";

export default async function ProductionStandardsPage() {
  const user = await requirePagePermission("production.work_order.view");
  const [view, edit, approve] = await Promise.all([
    checkPermission({ userId: user.id, permission: "production.work_order.view" }),
    checkPermission({ userId: user.id, permission: "production.work_order.update" }),
    checkPermission({ userId: user.id, permission: "production.work_order.approve" }),
  ]);
  if (!view.allowed || !view.scopes.includes(DataScope.ALL)) redirect("/forbidden");
  return <OperationStandardsClient currentUserId={user.id}
    canCreate={edit.allowed && edit.scopes.includes(DataScope.ALL)}
    canApprove={approve.allowed && approve.scopes.includes(DataScope.ALL)} />;
}
