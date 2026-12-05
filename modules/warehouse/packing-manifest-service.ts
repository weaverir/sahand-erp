import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { PACKING_VIEW, PackingReadinessError } from './packing-readiness-policy';
import { readPackingReadinessInTransaction } from './packing-readiness-service';
import { allocatePackages, parsePackingCommand, PACKING_MANIFEST_VIEW, PACKING_MANIFEST_MANAGE, PACKING_RESERVATION, MAX_PACKAGES } from './packing-manifest-policy';
import { PACKING_CONFIRM,parseConfirmation,verifyObservedPackages,verifyCurrentAllocation } from './packing-confirmation-policy';
import { projectDispatchRemainders } from './dispatch-posting-policy';
import { PACKING_MATERIALS,PACKING_REVERSE } from './packing-material-policy';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
async function authorize(tx:Prisma.TransactionClient,actor:string,write=false){
 for(const permission of [...PACKING_VIEW,PACKING_MANIFEST_VIEW,...(write?[PACKING_MANIFEST_MANAGE]:[])]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))fail('مجوز سراسری بسته‌بندی و اطلاعات مرجع لازم است.',403);}
}
const manifestSelect={id:true,status:true,createdByUserId:true,physicalConfirmation:{select:{verifiedAt:true,note:true}},materialPosting:{select:{postedAt:true,mode:true,note:true}},createdAt:true,note:true,cancelledAt:true,cancelNote:true,packages:{take:MAX_PACKAGES+1,orderBy:{sequence:'asc' as const},select:{id:true,sequence:true,salesOrderLineId:true,itemId:true,batchId:true,locationId:true,quantity:true,initialQuantity:true,producedQuantity:true,producedReservationId:true,item:{select:{sku:true,name:true}},batch:{select:{batchNumber:true}},location:{select:{name:true,warehouse:{select:{name:true}}}}}}} as const;
async function orderIdentity(tx:Prisma.TransactionClient,order:string){
 const row=await tx.salesOrder.findUnique({where:{orderNumber:order},select:{id:true,orderNumber:true,deliveries:{where:{status:{not:'CANCELLED'}},take:1,select:{id:true}}}});if(!row)return fail('سفارش یافت نشد.',404);return row;
}
export async function readPackingManifest(actor:string,order:string){
 return prisma.$transaction(async tx=>{
  await authorize(tx,actor);const o=await orderIdentity(tx,order);
  const g=await checkPermission({userId:actor,permission:PACKING_MANIFEST_MANAGE},tx);
  const confirmGrant=await checkPermission({userId:actor,permission:PACKING_CONFIRM},tx);
  const materialsGrant=await checkPermission({userId:actor,permission:PACKING_MATERIALS},tx);
  const reverseGrant=await checkPermission({userId:actor,permission:PACKING_REVERSE},tx);
  const active=await tx.warehousePackingManifest.findMany({where:{salesOrderId:o.id,status:'DRAFT'},take:2,select:manifestSelect});
  if(active.length>1)return fail('پیش‌نویس تکراری است.');
  const posted=o.deliveries.length?await tx.warehouseOrderDispatch.findUnique({where:{salesOrderId:o.id},select:{manifestId:true,postedAt:true,deliveryId:true,evidence:true,delivery:{select:{id:true,salesOrderId:true,status:true,deliveryNumber:true,deliveryDate:true}},salesOrder:{select:{status:true}},manifest:{select:{...manifestSelect,salesOrderId:true}}}}):null;
  if(posted&&(active.length||posted.salesOrder.status!=='DISPATCHED'||posted.delivery.status!=='POSTED'||posted.delivery.salesOrderId!==o.id||posted.delivery.id!==posted.deliveryId||posted.delivery.id!==o.deliveries[0].id||posted.manifest.id!==posted.manifestId||posted.manifest.salesOrderId!==o.id||posted.manifest.status!=='DISPATCHED'||+posted.postedAt!==+posted.delivery.deliveryDate||!posted.manifest.physicalConfirmation||!posted.manifest.materialPosting))return fail('سوابق حواله خروج نیازمند بررسی است.');
  const history=await tx.warehousePackingManifest.findMany({where:{salesOrderId:o.id,status:'CANCELLED'},take:20,orderBy:[{createdAt:'desc'},{id:'asc'}],select:manifestSelect});
  if([...active,...history,...(posted?[posted.manifest]:[])].some(m=>m.packages.length>MAX_PACKAGES||!m.packages.length))return fail('سند بسته‌بندی نامعتبر است.');
  const project=(m:(typeof active)[number])=>({id:m.id,status:m.status,physicalConfirmation:m.physicalConfirmation?{verifiedAt:m.physicalConfirmation.verifiedAt.toISOString(),note:m.physicalConfirmation.note}:null,materialPosting:m.materialPosting?{postedAt:m.materialPosting.postedAt.toISOString(),mode:m.materialPosting.mode,note:m.materialPosting.note}:null,createdAt:m.createdAt.toISOString(),note:m.note,cancelledAt:m.cancelledAt?.toISOString()??null,cancelNote:m.cancelNote,packages:m.packages.map(p=>({id:p.id,sequence:p.sequence,lineId:p.salesOrderLineId,itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:p.quantity.toString(),initialQuantity:p.initialQuantity.toString(),producedQuantity:p.producedQuantity.toString(),sku:p.item.sku,itemName:p.item.name,batchNumber:p.batch.batchNumber,locationName:p.location.warehouse.name+' / '+p.location.name,code:'PACK-'+p.id}))});
  let coverage:Awaited<ReturnType<typeof readPackingReadinessInTransaction>>['detail']=null;let reason:string|null=null;
  if(!active.length&&!o.deliveries.length){try{coverage=(await readPackingReadinessInTransaction(tx,actor,{order})).detail;}catch(e){if(!(e instanceof PackingReadinessError)||e.statusCode===403)throw e;reason=e.message;}}
  if(o.deliveries.length&&!posted)reason='سفارش دارای سابقه حواله قدیمی است؛ بررسی دستی لازم است.';
  const postedRemainders=posted?projectDispatchRemainders(posted.evidence,posted.manifest.packages.map(p=>({id:p.id,salesOrderLineId:p.salesOrderLineId,itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:p.quantity.toString()}))):null;
  return {order:o.orderNumber,dispatch:posted?{number:posted.delivery.deliveryNumber,postedAt:posted.postedAt.toISOString(),manifest:project(posted.manifest),remainders:postedRemainders?.map(p=>{const x=posted.manifest.packages.find(x=>x.itemId===p.itemId&&x.batchId===p.batchId&&x.locationId===p.locationId)!;return {...p,sku:x.item.sku,batchNumber:x.batch.batchNumber,locationName:x.location.warehouse.name+' / '+x.location.name};})??null}:null,canManage:g.allowed&&g.scopes.includes('ALL'),canDispatch:!o.deliveries.length&&!!active[0]?.physicalConfirmation&&!!active[0]?.materialPosting&&active[0].createdByUserId!==actor,active:active[0]?project(active[0]):null,history:history.map(project),coverage,reason,canPostMaterials:materialsGrant.allowed&&materialsGrant.scopes.includes('ALL')&&!o.deliveries.length&&!!active[0]?.physicalConfirmation&&!active[0].materialPosting&&active[0].createdByUserId!==actor,canReverse:reverseGrant.allowed&&reverseGrant.scopes.includes('ALL')&&!o.deliveries.length&&!!active[0]?.physicalConfirmation&&active[0].createdByUserId!==actor,canCancel:!o.deliveries.length&&!active[0]?.physicalConfirmation,canConfirm:confirmGrant.allowed&&confirmGrant.scopes.includes('ALL')&&!o.deliveries.length&&!!active[0]&&!active[0].physicalConfirmation&&active[0].createdByUserId!==actor};
 },{isolationLevel:'RepeatableRead',timeout:20000});
}
export async function writePackingManifest(actor:string,raw:unknown){
 const input=parsePackingCommand(raw);
 try{return await prisma.$transaction(async tx=>{
  await authorize(tx,actor,true);const order=await orderIdentity(tx,input.order);if(order.deliveries.length)return fail('سند تحویل فعال وجود دارد؛ عملیات بسته‌بندی مجاز نیست.');
  const active=await tx.warehousePackingManifest.findMany({where:{salesOrderId:order.id,status:'DRAFT'},take:2,select:manifestSelect});
  if(active.length>1)return fail('پیش‌نویس تکراری است.');
  if(input.action==='CREATE'){
   if(active.length)return fail('پیش‌نویس فعال از قبل ثبت شده است.');
   const coverage=(await readPackingReadinessInTransaction(tx,actor,{order:input.order})).detail;
   if(!coverage||coverage.orderNumber!==order.orderNumber)return fail('پوشش سفارش یافت نشد.');
   const allocations=allocatePackages(coverage,input.packages);
   const manifest=await tx.warehousePackingManifest.create({data:{salesOrderId:order.id,createdByUserId:actor,note:input.note},select:{id:true}});
   for(const [index,p] of allocations.entries()){
    const id=randomUUID();let producedReservationId:string|null=null;
    if(p.producedQuantity!=='0'){
     const hold=await tx.stockReservation.create({data:{itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:p.producedQuantity,referenceType:PACKING_RESERVATION,referenceId:id,isActive:true},select:{id:true}});producedReservationId=hold.id;
    }
    await tx.warehousePackingPackage.create({data:{id,manifestId:manifest.id,sequence:index+1,salesOrderLineId:p.lineId,itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:p.quantity,initialQuantity:p.initialQuantity,producedQuantity:p.producedQuantity,producedReservationId}});
   }
   await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_PACKING_DRAFT_CREATED',entityType:'WarehousePackingManifest',entityId:manifest.id,details:{order:order.orderNumber,packages:allocations,note:input.note}}});
   return {id:manifest.id,status:'DRAFT'};
  }
  const m=active[0];if(!m||m.id!==input.manifestId||!m.packages.length||m.packages.length>MAX_PACKAGES)return fail('پیش‌نویس فعال تغییر کرده است.');
  if(m.physicalConfirmation)return fail('بسته‌بندی تأیید فیزیکی شده است؛ لغو پیش‌نویس مجاز نیست.');
  const holds=await tx.stockReservation.findMany({where:{referenceType:PACKING_RESERVATION,referenceId:{in:m.packages.map(p=>p.id)},isActive:true},take:MAX_PACKAGES+1,select:{id:true,referenceId:true,itemId:true,batchId:true,locationId:true,quantity:true}});
  if(holds.length!==m.packages.filter(p=>p.producedReservationId!==null).length)return fail('رزرو تکمیلی سند ناسازگار است.');
  for(const p of m.packages){
   const qty=p.producedQuantity.toString();if(qty==='0'){if(p.producedReservationId!==null||holds.some(h=>h.referenceId===p.id))return fail('رزرو غیرمنتظره.');continue;}
   const h=holds.find(h=>h.id===p.producedReservationId&&h.referenceId===p.id&&h.itemId===p.itemId&&h.batchId===p.batchId&&h.locationId===p.locationId&&h.quantity.toString()===qty);
   if(!h)return fail('رزرو تکمیلی تغییر کرده است.');
   const released=await tx.stockReservation.updateMany({where:{id:h.id,isActive:true,referenceType:PACKING_RESERVATION,referenceId:p.id,itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:qty},data:{isActive:false}});if(released.count!==1)return fail('رزرو تکمیلی هم‌زمان تغییر کرده است.');
  }
  const updated=await tx.warehousePackingManifest.updateMany({where:{id:m.id,salesOrderId:order.id,status:'DRAFT',physicalConfirmation:{is:null}},data:{status:'CANCELLED',cancelledAt:new Date(),cancelledByUserId:actor,cancelNote:input.note}});if(updated.count!==1)return fail('پیش‌نویس هم‌زمان تغییر کرده است.');
  await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_PACKING_DRAFT_CANCELLED',entityType:'WarehousePackingManifest',entityId:m.id,details:{order:order.orderNumber,note:input.note,releasedReservationIds:holds.map(h=>h.id)}}});return {id:m.id,status:'CANCELLED'};
 },{isolationLevel:'Serializable',timeout:20000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&['P2002','P2034'].includes(String(e.code)))return fail('تغییر هم‌زمان؛ فهرست را تازه کنید.');throw e;}
}

/** Confirm a physical count independently; no shipment, stock issue, or reservation mutation. */
export async function confirmPackingManifest(actor:string,raw:unknown){
 const input=parseConfirmation(raw);
 try{return await prisma.$transaction(async tx=>{
  await authorize(tx,actor);
  const grant=await checkPermission({userId:actor,permission:PACKING_CONFIRM},tx);if(!grant.allowed||!grant.scopes.includes('ALL'))return fail('مجوز تأیید فیزیکی لازم است.',403);
  const order=await orderIdentity(tx,input.order);if(order.deliveries.length)return fail('سند تحویل فعال وجود دارد.');
  const active=await tx.warehousePackingManifest.findMany({where:{salesOrderId:order.id,status:'DRAFT'},take:2,select:manifestSelect});
  const m=active[0];if(active.length!==1||!m||m.id!==input.manifestId||m.physicalConfirmation||!m.createdByUserId||m.createdByUserId===actor||!m.packages.length||m.packages.length>MAX_PACKAGES)return fail('سند فعال، مستقل و تأییدنشده لازم است.');
  const packages=m.packages.map(p=>({id:p.id,sequence:p.sequence,salesOrderLineId:p.salesOrderLineId,itemId:p.itemId,batchId:p.batchId,locationId:p.locationId,quantity:p.quantity.toString(),initialQuantity:p.initialQuantity.toString(),producedQuantity:p.producedQuantity.toString(),producedReservationId:p.producedReservationId}));
  const holds=await tx.stockReservation.findMany({where:{referenceType:PACKING_RESERVATION,referenceId:{in:packages.map(p=>p.id)},isActive:true},take:MAX_PACKAGES+1,select:{id:true,referenceType:true,referenceId:true,itemId:true,batchId:true,locationId:true,quantity:true,isActive:true}});
  const holdIds=verifyObservedPackages(packages,input.observed,holds.map(h=>({...h,quantity:h.quantity.toString()})));
  const coverage=(await readPackingReadinessInTransaction(tx,actor,{order:input.order},holdIds)).detail;
  if(!coverage||coverage.orderNumber!==order.orderNumber)return fail('پوشش معتبر سفارش یافت نشد.');
  verifyCurrentAllocation(coverage,packages);
  // CAS on the same manifest row also conflicts with concurrent cancellation.
  const updated=await tx.warehousePackingManifest.updateMany({where:{id:m.id,salesOrderId:order.id,status:'DRAFT',physicalConfirmation:{is:null}},data:{status:'DRAFT'}});if(updated.count!==1)return fail('سند هم‌زمان تغییر کرده است.');
  const evidence={version:1,packages,observed:input.observed,holdIds};
  const confirmation=await tx.warehousePackingConfirmation.create({data:{manifestId:m.id,verifiedByUserId:actor,note:input.note,evidence},select:{id:true,verifiedAt:true}});
  await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_PACKING_PHYSICAL_CONFIRMED',entityType:'WarehousePackingManifest',entityId:m.id,details:{order:order.orderNumber,confirmationId:confirmation.id,packageIds:packages.map(p=>p.id),note:input.note}}});
  return {id:m.id,confirmationId:confirmation.id,verifiedAt:confirmation.verifiedAt.toISOString()};
 },{isolationLevel:'Serializable',timeout:20000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&['P2002','P2034'].includes(String(e.code)))return fail('تغییر هم‌زمان؛ فهرست را تازه کنید.');throw e;}
}
