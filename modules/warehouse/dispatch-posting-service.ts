import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { PACKING_VIEW,PackingReadinessError } from './packing-readiness-policy';
import { PACKING_MANIFEST_VIEW,MAX_PACKAGES } from './packing-manifest-policy';
import { readDispatchPlanInTransaction } from './dispatch-plan-service';
import { DISPATCH_POST,DISPATCH_REFERENCE,parseDispatchCommand,assertDispatchPackages } from './dispatch-posting-policy';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
/** Whole order only; no partial dispatch, no customer delivery claim. */
export async function postOrderDispatch(actor:string,raw:unknown){
 const cmd=parseDispatchCommand(raw);
 try{return await prisma.$transaction(async tx=>{
  for(const permission of [...PACKING_VIEW,PACKING_MANIFEST_VIEW,DISPATCH_POST]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))return fail('مجوز سراسری ثبت قطعی حواله لازم است.',403);}
  const plan=await readDispatchPlanInTransaction(tx,actor,cmd.order);
  if(plan.order!==cmd.order||plan.manifestId!==cmd.manifestId||plan.status!=='READY_FOR_DISPATCH_REVIEW')return fail('پیش‌بررسی یا سند فعال تغییر کرده است.');
  const order=await tx.salesOrder.findUnique({where:{orderNumber:cmd.order},select:{id:true,orderNumber:true,status:true,deliveries:{take:1,select:{id:true}}}});
  if(!order||order.orderNumber!==cmd.order||!['CONFIRMED','IN_PRODUCTION'].includes(order.status)||order.deliveries.length)return fail('سفارش قبلاً حواله دارد یا وضعیت آن تغییر کرده است.');
  const m=await tx.warehousePackingManifest.findUnique({where:{id:cmd.manifestId},select:{id:true,salesOrderId:true,status:true,createdByUserId:true,physicalConfirmation:{select:{id:true,verifiedByUserId:true}},materialPosting:{select:{id:true}},packages:{orderBy:{sequence:'asc'},take:MAX_PACKAGES+1,select:{id:true,salesOrderLineId:true,itemId:true,batchId:true,locationId:true,quantity:true}}}});
  if(!m||m.salesOrderId!==order.id||m.status!=='DRAFT'||!m.physicalConfirmation||!m.materialPosting||!m.createdByUserId||m.createdByUserId===actor||m.packages.length!==plan.packageCount)return fail('سند کامل و مسئول مستقل از ایجادکننده لازم است.');
  const packages=m.packages.map(p=>({...p,quantity:p.quantity.toString()}));
  const holdIds=assertDispatchPackages(packages,plan.positions,cmd.observedCodes);
  const holds=await tx.stockReservation.findMany({where:{id:{in:holdIds},isActive:true},take:holdIds.length+1,select:{id:true,isActive:true,referenceType:true,referenceId:true,itemId:true,batchId:true,locationId:true,quantity:true}});
  if(holds.length!==holdIds.length||new Set(holds.map(h=>h.id)).size!==holdIds.length||holds.some(h=>!h.isActive||!holdIds.includes(h.id)||!plan.positions.some(p=>p.reservationIds.includes(h.id)&&p.itemId===h.itemId&&p.batchId===h.batchId&&p.locationId===h.locationId)))return fail('رزرو اختصاصی تغییر کرده است.');
  const now=new Date(),dispatchId=randomUUID(),deliveryNumber='OUT-'+dispatchId;
  const updated=await tx.warehousePackingManifest.updateMany({where:{id:m.id,salesOrderId:order.id,status:'DRAFT',physicalConfirmation:{isNot:null},materialPosting:{isNot:null}},data:{status:'DISPATCHED'}});if(updated.count!==1)return fail('سند هم‌زمان تغییر کرده است.');
  const orderUpdate=await tx.salesOrder.updateMany({where:{id:order.id,status:order.status,deliveries:{none:{}}},data:{status:'DISPATCHED'}});if(orderUpdate.count!==1)return fail('سفارش هم‌زمان تغییر کرده است.');
  const delivery=await tx.delivery.create({data:{deliveryNumber,salesOrderId:order.id,status:'POSTED',deliveryDate:now,notes:cmd.note},select:{id:true}});
  for(const pos of plan.positions){const result=await tx.stockBalance.updateMany({where:{id:pos.balanceId,itemId:pos.itemId,batchId:pos.batchId,locationId:pos.locationId,status:'AVAILABLE',quantity:pos.before},data:{quantity:{decrement:pos.quantity}}});if(result.count!==1)return fail('مانده کالا هم‌زمان تغییر کرده است.');}
  for(const h of holds){const result=await tx.stockReservation.updateMany({where:{id:h.id,isActive:true,referenceType:h.referenceType,referenceId:h.referenceId,itemId:h.itemId,batchId:h.batchId,locationId:h.locationId,quantity:h.quantity},data:{isActive:false}});if(result.count!==1)return fail('رزرو اختصاصی هم‌زمان تغییر کرده است.');}
  const lines=[];
  for(const p of packages){const movement=await tx.stockMovement.create({data:{itemId:p.itemId,batchId:p.batchId,sourceLocationId:p.locationId,destinationLocationId:null,quantity:p.quantity,movementType:'SALES_SHIPMENT',status:'POSTED',postedAt:now,referenceType:DISPATCH_REFERENCE,referenceId:dispatchId,description:'Warehouse dispatch / '+deliveryNumber},select:{id:true}});
   const line=await tx.deliveryLine.create({data:{deliveryId:delivery.id,salesOrderLineId:p.salesOrderLineId,itemId:p.itemId,batchId:p.batchId,sourceLocationId:p.locationId,quantity:p.quantity,stockMovementId:movement.id},select:{id:true}});lines.push({...p,movementId:movement.id,deliveryLineId:line.id});}
  const evidence={version:1,confirmationId:m.physicalConfirmation.id,materialPostingId:m.materialPosting.id,positions:plan.positions.map(p=>({itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,balanceId:p.balanceId,before:p.before,quantity:p.quantity,after:p.after,otherReserved:p.otherReserved,packageIds:p.packageIds,reservationIds:p.reservationIds})),lines,observedCodes:cmd.observedCodes,reservationIds:holdIds};
  await tx.warehouseOrderDispatch.create({data:{id:dispatchId,salesOrderId:order.id,manifestId:m.id,deliveryId:delivery.id,postedByUserId:actor,postedAt:now,note:cmd.note,evidence}});
  await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_ORDER_DISPATCHED',entityType:'SalesOrder',entityId:order.id,details:{dispatchId,deliveryId:delivery.id,deliveryNumber,manifestId:m.id,note:cmd.note,evidence}}});
  return {status:'DISPATCHED' as const,order:cmd.order,deliveryNumber,postedAt:now.toISOString()};
 },{isolationLevel:'Serializable',timeout:45000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&['P2002','P2034','P2028'].includes(String(e.code)))return fail('تداخل یا پایان مهلت تراکنش؛ وضعیت حواله را دوباره بررسی کنید.');throw e;}
}
