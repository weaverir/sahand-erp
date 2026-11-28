import { redirect } from "next/navigation";
import DashboardView from "./page-client";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { readDashboardSummary } from "@/modules/dashboard/dashboard-summary-service";

export default async function DashboardPage() {
  const user = await requirePagePermission("dashboard.dashboard.view");
  // Do not substitute zero or sample values when the read fails.
  let summary: Awaited<ReturnType<typeof readDashboardSummary>>;
  try {
    summary = await readDashboardSummary(user.id, true);
  } catch {
    return <DashboardView fullName={user.fullName} summary={null} />;
  }
  if (!summary) redirect("/forbidden");
  return <DashboardView fullName={user.fullName} summary={summary} />;
}
