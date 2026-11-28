import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { readMrpSnapshot } from "@/modules/mrp/mrp-prisma-preview";
import { actPurchase } from "./purchase-request-service";
import { PURCHASE_BASE, PURCHASE_CREATE, PurchaseError } from "./purchase-request-policy";
import { assertPlanningOrder, parseLinkedPurchase, planWorkOrderNeed, validateLinkedNeed } from "./work-order-purchase-policy";

const select = {id:true,orderNumber:true,status:true,plannedQuantity:true,productProfileId:true,bomVersionId:true,actualStartAt:true,actualEndAt:true,productProfile:{select:{itemId:true,item:{select:{isActive:true,itemType:true,baseUnit:true}}}},bomVersion:{select:{productProfileId:true,status:true}},_count:{select:{productionRuns:true,materialKits:true,productionShiftSessions:true}}} as const;
async function calculate(tx:Prisma.TransactionClient,where:Prisma.WorkOrderWhereUniqueInput){
  const order=await tx.workOrder.findUnique({where,select});
  if(!order)throw new PurchaseError("دستور تولید پیدا نشد.",404);
  const quantity=assertPlanningOrder(order);
  const snapshot=await readMrpSnapshot(tx,[{itemId:order.productProfile.itemId,quantity}],new Date());
  const plan=planWorkOrderNeed(order,snapshot);
  const links=await tx.warehousePurchaseRequest.findMany({where:{workOrderId:order.id,status:{in:["PENDING","APPROVED"]}},select:{id:true,itemId:true,status:true},take:1001});
  if(links.length>1000)throw new PurchaseError("تعداد درخواست‌های مرتبط از سقف بررسی بیشتر است.");
  return { ...plan, links };
}
export async function readWorkOrderPurchase(actor:string,orderNumber:string){
  return prisma.$transaction(async tx=>{
    for(const permission of [...PURCHASE_BASE,"production.work_order.view","warehouse.purchase_order.view"]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes("ALL"))throw new PurchaseError("مجوز سراسری تولید و خرید لازم است.",403);}
    const g=await checkPermission({userId:actor,permission:PURCHASE_CREATE},tx);
    return {...await calculate(tx,{orderNumber}),canCreate:g.allowed&&g.scopes.includes("ALL")};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
export async function createWorkOrderPurchase(actor:string,raw:unknown){
  const {workOrderId,expectedBomVersionId,expectedShortage,input}=parseLinkedPurchase(raw);
  // actPurchase owns the Serializable transaction, normal validation, audit and retries.
  return actPurchase(actor,input,{workOrderId,expectedBomVersionId,validate:async(tx,command,itemId,unit)=>{
    const plan=await calculate(tx,{id:workOrderId});
    if(plan.bomVersionId!==expectedBomVersionId)throw new PurchaseError("نسخه BOM تغییر کرده است؛ دوباره محاسبه کنید.");
    const line=validateLinkedNeed(plan.lines.find(l=>l.itemId===itemId),unit,command.quantity,expectedShortage,plan.links.some(l=>l.itemId===itemId));
    return {workOrderId,mrpBomVersionId:plan.bomVersionId,mrpEvidence:{asOf:plan.asOf,orderNumber:plan.orderNumber,plannedQuantity:plan.plannedQuantity,bomVersions:plan.bomVersions,required:line.required,allocatedFromStock:line.allocatedFromStock,uncovered:line.uncovered,uncertainStockExcluded:line.uncertainStockExcluded,unit:line.baseUnit,requestedQuantity:command.quantity}};
  }});
}
