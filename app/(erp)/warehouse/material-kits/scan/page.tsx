import { requirePagePermission } from "@/modules/permissions/page-access";
import MaterialKitScanClient from "./scan-client";
export default async function ScanKitPage({searchParams}:{searchParams:Promise<{code?:string}>}){
  await requirePagePermission("production.work_order.view");
  const params=await searchParams;
  return <MaterialKitScanClient code={params.code??""}/>;
}
