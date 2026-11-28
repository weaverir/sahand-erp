import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import MrpPreviewClient from "./page-client";

/**
 * ERP-only MRP preview and separately authorized purchase panel.
 * The API endpoints independently enforce their own permissions and scopes.
 * This check prevents a user with insufficient scope from seeing a usable form.
 */
export default async function MrpPreviewPage() {
  const user = await requirePagePermission("items.items.view");

  const permissions = await Promise.all(
    [
      "items.items.view",
      "warehouse.stock.view",
      "production.work_order.view",
    ].map((permission) =>
      checkPermission({ userId: user.id, permission })
    )
  );

  if (
    permissions.some(
      (permission) =>
        !permission.allowed || !permission.scopes.includes(DataScope.ALL)
    )
  ) {
    redirect("/forbidden");
  }

  const purchasePermissions = await Promise.all(["warehouse.purchase_request.view", "warehouse.purchase_order.view"].map(permission => checkPermission({userId:user.id,permission})));
  const canViewLinkedPurchases = purchasePermissions.every(permission => permission.allowed && permission.scopes.includes(DataScope.ALL));
  return <MrpPreviewClient canViewLinkedPurchases={canViewLinkedPurchases} />;
}
