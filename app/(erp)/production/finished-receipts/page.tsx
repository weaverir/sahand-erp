import { redirect } from "next/navigation";
import { checkPermission } from "@/modules/permissions/access-control";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { FINISHED_REQUEST,FINISHED_RECEIVE,FINISHED_QUALITY } from "@/modules/production/finished-receipt-policy";
import FinishedReceiptClient from "./finished-receipt-client";
export default async function FinishedReceiptsPage(){
 const user=await requirePagePermission("production.work_order.view");
 const grants=await Promise.all(["production.work_order.view","warehouse.stock.view","items.items.view",FINISHED_REQUEST,FINISHED_RECEIVE,FINISHED_QUALITY].map(permission=>checkPermission({userId:user.id,permission})));
 const all=grants.map(g=>g.allowed&&g.scopes.includes("ALL"));if(!all.slice(0,3).every(Boolean)||!all.slice(3).some(Boolean))redirect("/forbidden");
 return <FinishedReceiptClient/>;
}
