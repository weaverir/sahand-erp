import { redirect } from "next/navigation";
import { DataScope } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import MrpSetupClient from "./page-client";

/** Dedicated DB-backed setup screen. Legacy /items demo remains unchanged. */
export default async function MrpSetupPage() {
  const user = await requirePagePermission("items.items.view");
  const names = [
    "items.items.view",
    "production.work_order.view",
    "items.items.create",
    "production.work_order.create",
    "production.work_order.approve",
  ] as const;
  const checks = await Promise.all(
    names.map((permission) => checkPermission({ userId: user.id, permission }))
  );
  const allowed = checks.map((permission) =>
    permission.allowed && permission.scopes.includes(DataScope.ALL)
  );
  if (!allowed[0] || !allowed[1]) redirect("/forbidden");

  return <MrpSetupClient canCreateItem={allowed[2]} canCreateBom={allowed[3]} canApproveBom={allowed[4]} />;
}
