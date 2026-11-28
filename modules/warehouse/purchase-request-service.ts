import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { PurchaseError, PURCHASE_BASE, PURCHASE_CREATE, PURCHASE_APPROVE, parsePurchaseCommand, purchaseQuantity, purchaseTransition, type parsePurchaseQuery } from "./purchase-request-policy";
function fail(message:string,statusCode=409):never{throw new PurchaseError(message,statusCode);}
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const g=await checkPermission({userId:actor,permission},tx);return g.allowed&&g.scopes.includes("ALL");}
async function requireGrant(tx:Prisma.TransactionClient,actor:string,permission:string){if(!await allowed(tx,actor,permission))fail("مجوز سراسری لازم است.",403);}
async function base(tx:Prisma.TransactionClient,actor:string){for(const permission of PURCHASE_BASE)await requireGrant(tx,actor,permission);}
async function serial<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){for(let attempt=0;attempt<3;attempt++){try{return await prisma.$transaction(fn,{isolationLevel:"Serializable",timeout:15000});}catch(e){const code=e&&typeof e==="object"&&"code" in e?e.code:null;if((code==="P2034"||code==="P2002")&&attempt<2)continue;if(code==="P2034"||code==="P2002")fail("ثبت هم‌زمان؛ درخواست را دوباره بررسی کنید.");throw e;}}return fail("ثبت ناموفق بود.");}
const select={id:true,supplyCycleClosedAt:true,supplyCycleCloseNote:true,supplyCycleClosedBy:{select:{fullName:true}},productionSupplyRequestId:true,productionSupplyRequest:{select:{requiredBy:true}},workOrderId:true,mrpBomVersionId:true,workOrder:{select:{orderNumber:true}},itemId:true,supplierId:true,itemSku:true,supplierCode:true,unit:true,quantity:true,note:true,status:true,revision:true,requestedByUserId:true,decidedByUserId:true,decisionNote:true,decidedAt:true,createdAt:true,item:{select:{name:true,isActive:true,baseUnit:true}},supplier:{select:{name:true,isActive:true}},requester:{select:{fullName:true}},decider:{select:{fullName:true}}} as const;
// Optional internal context; the legacy public API never passes it.
type LinkedContext = { workOrderId: string; expectedBomVersionId: string; validate: (tx: Prisma.TransactionClient, input: Extract<ReturnType<typeof parsePurchaseCommand>,{action:"REQUEST"}>, itemId:string, unit:string) => Promise<{workOrderId:string;mrpBomVersionId:string;mrpEvidence:Prisma.InputJsonValue}> };
type SupplyContext = { id:string; validate:(tx:Prisma.TransactionClient,input:Extract<ReturnType<typeof parsePurchaseCommand>,{action:"REQUEST"}>,itemId:string,unit:string)=>Promise<Prisma.InputJsonValue> };
export async function actPurchase(actor:string,raw:unknown,linked?:LinkedContext,supply?:SupplyContext){
  const input=parsePurchaseCommand(raw);
  if(supply&&(linked||input.action!=="REQUEST"))fail("عملیات نامعتبر است.",400);
  return serial(async tx=>{
    await base(tx,actor);await requireGrant(tx,actor,input.action==="REQUEST"||input.action==="CANCEL"?PURCHASE_CREATE:PURCHASE_APPROVE);
    if(supply){await requireGrant(tx,actor,"production.work_order.view");await requireGrant(tx,actor,"warehouse.purchase_order.view");}
    if(linked){if(input.action!=="REQUEST")fail("عملیات نامعتبر است.",400);await requireGrant(tx,actor,"production.work_order.view");await requireGrant(tx,actor,"warehouse.purchase_order.view");}
    const existing=await tx.warehousePurchaseRequest.findUnique({where:{id:input.requestId},select});
    if(input.action==="REQUEST"){
      if(existing){if((existing.productionSupplyRequestId??null)!==(supply?.id??null)||(existing.workOrderId??null)!==(linked?.workOrderId??null)||(linked&&existing.mrpBomVersionId!==linked.expectedBomVersionId)||existing.requestedByUserId!==actor||existing.itemSku!==input.sku||existing.supplierCode!==input.supplierCode||existing.quantity.toString()!==input.quantity||existing.note!==input.note)fail("شناسه درخواست قبلاً استفاده شده است.");return {id:existing.id,status:existing.status,revision:existing.revision};}
      const [item,supplier]=await Promise.all([tx.item.findUnique({where:{sku:input.sku},select:{id:true,sku:true,baseUnit:true,isActive:true}}),tx.supplier.findUnique({where:{code:input.supplierCode},select:{id:true,code:true,isActive:true}})]);
      if(!item||!item.isActive||!supplier||!supplier.isActive)fail("کالا یا تأمین‌کننده فعال پیدا نشد.",422);
      const quantity=purchaseQuantity(input.quantity,item.baseUnit);
      const provenance=linked?await linked.validate(tx,input,item.id,item.baseUnit):{};
      const supplyProvenance=supply?{productionSupplyRequestId:supply.id,productionSupplyEvidence:await supply.validate(tx,input,item.id,item.baseUnit)}:{};
      const created=await tx.warehousePurchaseRequest.create({data:{...provenance,...supplyProvenance,id:input.requestId,itemId:item.id,supplierId:supplier.id,itemSku:item.sku,supplierCode:supplier.code,unit:item.baseUnit,quantity,note:input.note,requestedByUserId:actor},select:{id:true,status:true,revision:true}});
      await tx.auditLog.create({data:{actorUserId:actor,action:"PURCHASE_REQUEST_CREATE",entityType:"WarehousePurchaseRequest",entityId:created.id,details:{itemId:item.id,supplierId:supplier.id,quantity,unit:item.baseUnit,note:input.note,...(linked?{workOrderId:linked.workOrderId}:{}),...supplyProvenance}}});
      return created;
    }
    if(!existing)fail("درخواست پیدا نشد.",404);
    const status=purchaseTransition(existing,input,actor);
    if(status==="APPROVED"&&(!existing.item.isActive||!existing.supplier.isActive||existing.item.baseUnit!==existing.unit))fail("کالا، واحد یا تأمین‌کننده تغییر کرده است؛ درخواست جدید لازم است.");
    // Only supply-linked approvals need the live material check; deny/reject/cancel stay available.
    const supplyApproval=status==="APPROVED"&&existing.productionSupplyRequestId
      ? await (await import("./production-supply-progress-service")).validateSupplyApproval(tx,actor,{...existing,productionSupplyRequestId:existing.productionSupplyRequestId})
      : null;
    const changed=await tx.warehousePurchaseRequest.updateMany({where:{id:existing.id,status:"PENDING",revision:input.expectedRevision},data:{status,revision:2,decidedByUserId:actor,decidedAt:new Date(),decisionNote:input.note}});
    if(changed.count!==1)fail("درخواست هم‌زمان تغییر کرده است.");
    await tx.auditLog.create({data:{actorUserId:actor,action:`PURCHASE_REQUEST_${input.action}`,entityType:"WarehousePurchaseRequest",entityId:existing.id,details:{before:"PENDING",after:status,revision:2,note:input.note,...(supplyApproval?{supplyApproval}:{})}}});
    return {id:existing.id,status,revision:2};
  });
}
export async function readPurchases(actor:string,q:ReturnType<typeof parsePurchaseQuery>){
  return prisma.$transaction(async tx=>{
    await base(tx,actor);
    const [create,approve]=await Promise.all([allowed(tx,actor,PURCHASE_CREATE),allowed(tx,actor,PURCHASE_APPROVE)]);
    const rows=await tx.warehousePurchaseRequest.findMany({where:q.status==="ALL"?{}:{status:q.status},orderBy:[{createdAt:"desc"},{id:"asc"}],skip:(q.page-1)*30,take:31,select});
    const selected=q.requestId?await tx.warehousePurchaseRequest.findUnique({where:{id:q.requestId},select}):null;if(q.requestId&&!selected)fail("درخواست پیدا نشد.",404);
    const serialize=(r:typeof rows[number])=>({...r,productionSupplyRequest:r.productionSupplyRequest?{requiredBy:r.productionSupplyRequest.requiredBy.toISOString().slice(0,10)}:null,supplyCycleClosedAt:r.supplyCycleClosedAt?.toISOString()??null,quantity:r.quantity.toString(),createdAt:r.createdAt.toISOString(),decidedAt:r.decidedAt?.toISOString()??null});
    const canCloseSupplyCycle=Boolean(selected?.productionSupplyRequestId&&selected.status==="APPROVED"&&!selected.supplyCycleClosedAt&&selected.requestedByUserId!==actor&&approve&&await allowed(tx,actor,"production.work_order.view")&&await allowed(tx,actor,"warehouse.purchase_order.view"));
    return {actor,grants:{create,approve},canCloseSupplyCycle,rows:rows.slice(0,30).map(serialize),hasNext:rows.length>30,selected:selected?serialize(selected):null};
  },{isolationLevel:"RepeatableRead",timeout:15000});
}
