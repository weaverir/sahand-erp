import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { DeskError } from '../sales/order-policy';
import { MRP_PURCHASE_GRANTS, MrpPurchaseError, type PurchaseExclusionStage } from './mrp-purchase-policy';
import { OrderError } from './purchase-order-policy';
import { PurchaseReceiptError } from './purchase-receipt-policy';
import { validateSupplyPurchase } from './production-supply-purchase-policy';
import { PurchaseError } from './purchase-request-policy';
import { loadMrpPurchaseSummary } from './mrp-purchase-service';
import { calculateSupplyProgress, parseSupplyId, type SupplyOrder, type SupplySource, type StockSupplySource } from './production-supply-progress-policy';
import { KIT_MEASURED_UNIT_SET, KIT_REFERENCE_TYPE } from './material-kit-policy';
import { verifiedMeasurementRemaining } from './stock-measurement-policy';
const fail=(message:string,status=409):never=>{throw new DeskError(message,status);};
export async function readSupplyProgress(actor:string,rawId:unknown){
  const id=parseSupplyId(rawId);
  return prisma.$transaction(tx=>loadSupplyProgress(tx,actor,id),{isolationLevel:'RepeatableRead',timeout:20000});
}

/** Transaction-scoped reader shared with the controlled purchase conversion. */
export async function loadSupplyProgress(tx:Prisma.TransactionClient,actor:string,id:string,excludeRequestId?:string,excludeStage:PurchaseExclusionStage="PENDING_REQUEST"){
    for(const permission of MRP_PURCHASE_GRANTS){const grant=await checkPermission({userId:actor,permission},tx);if(!grant.allowed||!grant.scopes.includes('ALL'))return fail('مجوز سراسری مشاهده تولید، موجودی و خرید لازم است.',403);}
    const r=await tx.productionSupplyRequest.findUnique({where:{id},select:{id:true,salesOrderId:true,stockWorkOrderId:true,stockWorkOrder:{select:{id:true,orderNumber:true,stockProductionRequestId:true,salesOrderLineId:true,stockProductionRequest:{select:{status:true,createdById:true,reviewedById:true}}}},itemId:true,itemSku:true,itemName:true,unit:true,locationId:true,quantity:true,requiredQuantity:true,coveredQuantity:true,requiredBy:true,item:{select:{sku:true,baseUnit:true,isActive:true}},location:{select:{name:true,isActive:true,warehouse:{select:{name:true,isActive:true}}}},release:{select:{evidence:true,review:{select:{salesOrder:{select:{orderNumber:true,status:true}}}}}}}});
    if(!r)return fail('درخواست تأمین یافت نشد.',404);
    if(!r.item.isActive||r.item.sku!==r.itemSku||r.item.baseUnit!==r.unit||!r.location.isActive||!r.location.warehouse.isActive)return fail('کالا یا محل برداشت تغییر کرده است؛ بررسی دستی لازم است.');
    let origin:Pick<SupplySource,"salesOrderId"|"salesStatus"|"evidence">|Pick<StockSupplySource,"stockWorkOrderId"|"evidence">;
    let orderNumber:string;
    if(r.stockWorkOrderId){
      const w=r.stockWorkOrder;
      if(r.salesOrderId||r.release||!w||w.id!==r.stockWorkOrderId||w.salesOrderLineId!==null||!w.stockProductionRequestId||w.stockProductionRequest?.status!=="APPROVED"||!w.stockProductionRequest.reviewedById||w.stockProductionRequest.reviewedById===w.stockProductionRequest.createdById)return fail('منشأ مستقل درخواست تأمین نامعتبر است.');
      const events=await tx.auditLog.findMany({where:{entityType:"StockProductionRequest",entityId:w.stockProductionRequestId,action:"STOCK_PRODUCTION_RELEASED"},take:2,select:{actorUserId:true,details:true}});
      if(events.length!==1||!events[0].actorUserId||events[0].actorUserId===w.stockProductionRequest.createdById)return fail('سند آزادسازی مستقل معتبر نیست.');
      origin={stockWorkOrderId:w.id,evidence:events[0].details};orderNumber=w.orderNumber;
    }else{
      if(!r.salesOrderId||!r.release||r.stockWorkOrder)return fail('منشأ فروش درخواست تأمین نامعتبر است.');
      origin={salesOrderId:r.salesOrderId,salesStatus:r.release.review.salesOrder.status,evidence:r.release.evidence};orderNumber=r.release.review.salesOrder.orderNumber;
    }
    const raw=await tx.workOrder.findMany({where:r.stockWorkOrderId?{id:r.stockWorkOrderId}:{salesOrderLine:{is:{salesOrderId:r.salesOrderId!}}},orderBy:{id:'asc'},take:11,select:{id:true,salesOrderLineId:true,orderNumber:true,plannedQuantity:true,status:true,bomVersionId:true,routingVersionId:true,bomSnapshot:true,bomVersion:{select:{status:true,lines:{take:101,orderBy:{sequence:'asc'},select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}},materialKits:{take:101,orderBy:{id:'asc'},select:{id:true,sequence:true,targetFinishedPieces:true,sourceLocationId:true,status:true,issuedAt:true,issuedByUserId:true,acceptedAt:true,lines:{where:{itemId:r.itemId},take:101,select:{itemId:true,batchId:true,reservationId:true,quantity:true,reservation:{select:{id:true,itemId:true,batchId:true,locationId:true,referenceType:true,referenceId:true,quantity:true,isActive:true}}}}}}}});
    if(raw.length>10||raw.some(o=>o.materialKits.length>100||o.bomVersion.lines.length>100||o.bomVersion.lines.some(l=>l.isOptional||!l.componentItem.isActive)||o.materialKits.some(k=>k.lines.length>100)))return fail('تعداد یا اعتبار سوابق تولید خارج از حدود بررسی است.');
    const orders:SupplyOrder[]=raw.map(o=>({id:o.id,lineId:o.salesOrderLineId,orderNumber:o.orderNumber,quantity:o.plannedQuantity.toString(),status:o.status,bomVersionId:o.bomVersionId,routingVersionId:o.routingVersionId,bomStatus:o.bomVersion.status,bomSnapshot:o.bomSnapshot,materials:o.bomVersion.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()})),kits:o.materialKits.map(k=>({...k,lines:k.lines.map(l=>({...l,quantity:l.quantity.toString(),reservation:{...l.reservation,quantity:l.reservation.quantity.toString()}}))}))}));
    const kitIds=orders.flatMap(o=>o.kits.map(k=>k.id));
    const [balances,holds,moves]=await Promise.all([
      tx.stockBalance.findMany({where:{itemId:r.itemId,locationId:r.locationId,status:'AVAILABLE',quantity:{gt:0},batch:{qualityStatus:'APPROVED'}},take:5001,select:{itemId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true}},measurements:{where:{status:'APPROVED'},take:2,select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}}}}),
      tx.stockReservation.findMany({where:{itemId:r.itemId,locationId:r.locationId,isActive:true},take:5001,select:{id:true,itemId:true,batchId:true,quantity:true,referenceType:true,referenceId:true}}),
      tx.stockMovement.findMany({where:{itemId:r.itemId,referenceType:KIT_REFERENCE_TYPE,referenceId:{in:kitIds}},take:2001,select:{id:true,itemId:true,batchId:true,quantity:true,referenceId:true,description:true,sourceLocationId:true,destinationLocationId:true,movementType:true,status:true,postedAt:true}}),
    ]);
    if(balances.length>5000||holds.length>5000||moves.length>2000)return fail('تعداد سوابق انبار بیش از سقف بررسی است.');
    const eligible=balances.map(b=>{if(!b.batchId||b.batch?.itemId!==r.itemId||b.batch.qualityStatus!=='APPROVED'||b.measurements.length>1)return fail('بچ یا سند اندازه‌گیری ناسازگار است.');const c=b.measurements[0];return {itemId:b.itemId,batchId:b.batchId,verified:KIT_MEASURED_UNIT_SET.has(r.unit)?verifiedMeasurementRemaining(b.quantity.toString(),c?{status:c.status,verifiedRemaining:c.verifiedRemaining?.toString()??null,unverifiedBookQuantity:c.unverifiedBookQuantity?.toString()??null}:null)??'0':b.quantity.toString()};});
    const day=r.requiredBy.toISOString().slice(0,10);
    let progress:ReturnType<typeof calculateSupplyProgress>;
    try{progress=calculateSupplyProgress({...origin,itemId:r.itemId,sku:r.itemSku,name:r.itemName,unit:r.unit,locationId:r.locationId,required:r.requiredQuantity.toString(),initialCovered:r.coveredQuantity.toString(),initialShortage:r.quantity.toString(),requiredBy:day},orders,eligible,holds.map(h=>({...h,quantity:h.quantity.toString()})),moves.map(m=>({...m,quantity:m.quantity.toString()})));}catch(e){if(e instanceof DeskError)throw e;return fail('سوابق مقدار یا برنامه مواد نامعتبر است؛ بررسی دستی لازم است.');}
    // This is item-wide purchasing evidence, not allocated supply for this particular order.
    // A broken purchase document must not be presented as zero outstanding purchases.
    let purchase:Awaited<ReturnType<typeof loadMrpPurchaseSummary>>;
    try{purchase=excludeRequestId===undefined?await loadMrpPurchaseSummary(tx,r.itemId):await loadMrpPurchaseSummary(tx,r.itemId,excludeRequestId,excludeStage);}catch(e){if(e instanceof MrpPurchaseError||e instanceof OrderError||e instanceof PurchaseReceiptError||e instanceof PurchaseError)return fail('سوابق خرید ناسازگار است؛ بررسی دستی لازم است.');throw e;}
    return {id:r.id,itemId:r.itemId,sku:r.itemSku,name:r.itemName,unit:r.unit,location:r.location.name,warehouse:r.location.warehouse.name,origin:r.stockWorkOrderId?"STOCK_PRODUCTION" as const:"SALES" as const,orderNumber,requiredBy:day,initialShortage:r.quantity.toString(),initialCovered:r.coveredQuantity.toString(),asOf:new Date().toISOString(),...progress,purchase:purchase.totals};
}

/** Revalidate a linked PENDING request inside the independent approval transaction. */
export async function validateSupplyApproval(tx:Prisma.TransactionClient,actor:string,request:{id:string;productionSupplyRequestId:string;itemId:string;itemSku:string;unit:string;quantity:{toString():string}}){
  try {
    const progress=await loadSupplyProgress(tx,actor,request.productionSupplyRequestId,request.id);
    validateSupplyPurchase(progress,{sku:request.itemSku,quantity:request.quantity.toString()},request.itemId,request.unit,false);
    return {supplyId:progress.id,required:progress.required,reserved:progress.reserved,issued:progress.issued,outstanding:progress.outstanding,free:progress.free,shortage:progress.shortage,requiredBy:progress.requiredBy,asOf:progress.asOf};
  } catch(e) {
    if(e instanceof DeskError)throw new PurchaseError(e.message,e.statusCode);
    throw e;
  }
}

/** Revalidate an approved request before creating or approving its purchase order. */
export async function validateSupplyOrder(tx:Prisma.TransactionClient,actor:string,request:{id:string;productionSupplyRequestId:string;itemId:string;itemSku:string;unit:string;quantity:{toString():string}},stage:"APPROVED_REQUEST"|"PENDING_ORDER"){
  try {
    const progress=await loadSupplyProgress(tx,actor,request.productionSupplyRequestId,request.id,stage);
    validateSupplyPurchase(progress,{sku:request.itemSku,quantity:request.quantity.toString()},request.itemId,request.unit,false);
    return {supplyId:progress.id,required:progress.required,reserved:progress.reserved,issued:progress.issued,outstanding:progress.outstanding,free:progress.free,shortage:progress.shortage,requiredBy:progress.requiredBy,asOf:progress.asOf};
  } catch(e) {
    if(e instanceof DeskError)throw new OrderError(e.message,e.statusCode);
    throw e;
  }
}
