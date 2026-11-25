import ItemsClient from "./page-client";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";

/** Preserve existing items page access while gating each database action. */
export default async function ItemsPage() {
  const user = await requirePagePermission("items.items.view");
  const names = [
    "items.items.view",
    "items.items.create",
    "items.items.update",
    "items.items.delete",
    "production.work_order.view",
    "production.work_order.create",
    "production.work_order.approve",
  ] as const;
  const checks = await Promise.all(names.map((permission) => checkPermission({ userId: user.id, permission })));
  const global = checks.map((entry) => entry.allowed && entry.scopes.includes(DataScope.ALL));
  return <ItemsClient
    canViewBom={global[0] && global[4]}
    canCreateItem={global[1]}
    canEditItem={global[2]}
    canDeactivateItem={global[3]}
    canCreateBom={global[0] && global[5]}
    canApproveBom={global[0] && global[6]}
  />;
}
