import { requirePagePermission } from "@/modules/permissions/page-access";
import { Suspense } from "react";
import StationScanClient from "./scan-client";
export default async function ProductionStationScanPage(){
  await requirePagePermission("production.work_order.view");
  return <Suspense fallback={<p dir="rtl">در حال آماده‌سازی اسکن...</p>}><StationScanClient/></Suspense>;
}
