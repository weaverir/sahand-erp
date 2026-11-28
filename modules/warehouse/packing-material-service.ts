import 'server-only';
import { randomUUID } from 'node:crypto';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { PACKING_VIEW,PackingReadinessError } from './packing-readiness-policy';
import { PACKING_MANIFEST_VIEW,PACKING_RESERVATION,MAX_PACKAGES } from './packing-manifest-policy';
import { verifyCurrentAllocation } from './packing-confirmation-policy';
import { readPackingReadinessInTransaction } from './packing-readiness-service';
import { PACKING_MATERIALS,PACKING_REVERSE,PACKING_MATERIAL_REFERENCE,parseMaterialCommand,parseReverseCommand,verifyConfirmedEvidence,verifyMaterialStock,type MaterialLine } from './packing-material-policy';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
async function authorize(tx:Prisma.TransactionClient,actor:string,action:string){for(const permission of [...PACKING_VIEW,PACKING_MANIFEST_VIEW,action]){const grant=await checkPermission({userId:actor,permission},tx);if(!grant.allowed||!grant.scopes.includes('ALL'))return fail('مجوز سراسری عملیات بسته‌بندی لازم است.',403);}}
async function serial<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){try{return await prisma.$transaction(fn,{isolationLevel:'Serializable',timeout:30000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&['P2002','P2034'].includes(String(e.code)))return fail('تغییر هم‌زمان؛ سند را دوباره بررسی کنید.');throw e;}}
async function confirmed(tx:Prisma.TransactionClient,actor:string,orderNumber:string,manifestId:string){
 const order=await tx.salesOrder.findUnique({where:{orderNumber},select:{id:true,orderNumber:true,deliveries:{where:{status:{not:'CANCELLED'}},take:1,select:{id:true}}}});if(!order||order.orderNumber!==orderNumber||order.deliveries.length)return fail('سفارش معتبر بدون سند خروج فعال لازم است.');
 const rows=await tx.warehousePackingManifest.findMany({where:{salesOrderId:order.id,status:'DRAFT'},take:2,select:{id:true,salesOrderId:true,createdByUserId:true,physicalConfirmation:{select:{id:true,verifiedByUserId:true,verifiedAt:true,note:true,evidence:true}},materialPosting:{select:{id:true,postedByUserId:true,mode:true}},packages:{orderBy:{sequence:'asc'},take:MAX_PACKAGES+1,select:{id:true,sequence:true,salesOrderLineId:true,itemId:true,batchId:true,locationId:true,quantity:true,initialQuantity:true,producedQuantity:true,producedReservationId:true}}}});
 const m=rows[0],c=m?.physicalConfirmation;if(rows.length!==1||!m||m.id!==manifestId||m.salesOrderId!==order.id||!c||!m.createdByUserId||!c.verifiedByUserId||c.verifiedByUserId===m.createdByUserId||actor===m.createdByUserId||!Number.isFinite(c.verifiedAt.getTime())||c.verifiedAt>new Date()||!m.packages.length||m.packages.length>MAX_PACKAGES)return fail('سند فعال با تأیید فیزیکی مستقل لازم است؛ ایجادکننده سند مجاز نیست.');
 const packages=m.packages.map(p=>({...p,quantity:p.quantity.toString(),initialQuantity:p.initialQuantity.toString(),producedQuantity:p.producedQuantity.toString()}));
 const rawHolds=await tx.stockReservation.findMany({where:{referenceType:PACKING_RESERVATION,referenceId:{in:packages.map(p=>p.id)},isActive:true},take:MAX_PACKAGES+1,select:{id:true,referenceType:true,referenceId:true,itemId:true,batchId:true,locationId:true,quantity:true,isActive:true}});
 const holds=rawHolds.map(h=>({...h,quantity:h.quantity.toString()}));const holdIds=verifyConfirmedEvidence(c.evidence,orderNumber,m.id,c.note,packages,holds);
 return {order,m,c,packages,holds,holdIds};
}
async function materialSnapshot(tx:Prisma.TransactionClient,line:MaterialLine,now:Date){
 const candidates=await tx.stockBalance.findMany({where:{status:'AVAILABLE',item:{sku:line.sku},batch:{batchNumber:line.batchNumber},location:{code:line.locationCode,warehouse:{code:line.warehouseCode}}},take:2,select:{id:true,itemId:true,batchId:true,locationId:true,quantity:true,item:{select:{sku:true,itemType:true,baseUnit:true,isActive:true}},batch:{select:{id:true,itemId:true,batchNumber:true,qualityStatus:true,expiryDate:true}},location:{select:{code:true,isActive:true,warehouse:{select:{code:true,isActive:true}}}}}});
 const b=candidates[0];if(candidates.length!==1||!b||!b.batch||b.batchId!==b.batch.id||b.itemId!==b.batch.itemId||b.item.sku!==line.sku||b.batch.batchNumber!==line.batchNumber||b.location.code!==line.locationCode||b.location.warehouse.code!==line.warehouseCode)return fail('مانده دقیق اقلام بسته‌بندی یافت نشد.');
 const batchId=b.batch.id;
 const [balances,movements,reservations,unbatchedHolds,openCount]=await Promise.all([
  tx.stockBalance.findMany({where:{batchId},take:1001,select:{id:true,itemId:true,batchId:true,locationId:true,status:true,quantity:true}}),
  tx.stockMovement.findMany({where:{batchId,status:'POSTED'},take:5001,select:{id:true,itemId:true,batchId:true,sourceLocationId:true,destinationLocationId:true,movementType:true,status:true,quantity:true,postedAt:true}}),
  tx.stockReservation.findMany({where:{batchId,isActive:true},take:2001,select:{id:true,itemId:true,batchId:true,locationId:true,quantity:true,isActive:true}}),
  tx.stockReservation.count({where:{itemId:b.itemId,locationId:b.locationId,batchId:null,isActive:true}}),
  tx.warehouseStockCount.findFirst({where:{batchId,locationId:b.locationId,status:{in:['OPEN','SUBMITTED']}},select:{id:true}}),
 ]);
 if(openCount||movements.some(m=>!m.postedAt||m.postedAt>now))return fail('شمارش باز یا زمان گردش نامعتبر است.');
 const previous=verifyMaterialStock({itemId:b.itemId,batchId,unit:b.item.baseUnit,qualityStatus:b.batch.qualityStatus,itemType:b.item.itemType,itemActive:b.item.isActive,locationActive:b.location.isActive,warehouseActive:b.location.warehouse.isActive,expiryDate:b.batch.expiryDate,locationId:b.locationId,balanceId:b.id,unbatchedHolds,now,requested:line.quantity,balances:balances.map(r=>({...r,quantity:r.quantity.toString()})),movements:movements.map(r=>({...r,quantity:r.quantity.toString(),postedAt:r.postedAt?.toISOString()??null})),reservations:reservations.map(r=>({...r,quantity:r.quantity.toString()}))});
 if(previous!==b.quantity.toString())return fail('مانده اقلام هم‌زمان تغییر کرده است.');
 return {...line,balanceId:b.id,itemId:b.itemId,batchId,locationId:b.locationId,unit:b.item.baseUnit,previous};
}
export async function postPackingMaterials(actor:string,raw:unknown){const cmd=parseMaterialCommand(raw);return serial(async tx=>{
 await authorize(tx,actor,PACKING_MATERIALS);const {order,m,c,packages,holdIds}=await confirmed(tx,actor,cmd.order,cmd.manifestId);if(m.materialPosting)return fail('مصرف اقلام قبلاً ثبت شده است.');
 const coverage=(await readPackingReadinessInTransaction(tx,actor,{order:cmd.order},holdIds)).detail;if(!coverage||coverage.orderNumber!==order.orderNumber)return fail('پوشش معتبر سفارش یافت نشد.');verifyCurrentAllocation(coverage,packages);
 const now=new Date(),postingId=randomUUID(),lines=[] as Awaited<ReturnType<typeof materialSnapshot>>[];
 for(const line of cmd.lines){const stock=await materialSnapshot(tx,line,now);if(lines.some(r=>r.balanceId===stock.balanceId))return fail('مانده تکراری است.');lines.push(stock);}
 const changed=await tx.warehousePackingManifest.updateMany({where:{id:m.id,status:'DRAFT',salesOrderId:order.id,physicalConfirmation:{isNot:null},materialPosting:{is:null}},data:{status:'DRAFT'}});if(changed.count!==1)return fail('سند هم‌زمان تغییر کرده است.');
 const evidenceLines=[];
 for(const line of lines){const updated=await tx.stockBalance.updateMany({where:{id:line.balanceId,itemId:line.itemId,batchId:line.batchId,locationId:line.locationId,status:'AVAILABLE',quantity:line.previous},data:{quantity:{decrement:line.quantity}}});if(updated.count!==1)return fail('مانده اقلام هم‌زمان تغییر کرده است.');
  const move=await tx.stockMovement.create({data:{itemId:line.itemId,batchId:line.batchId,sourceLocationId:line.locationId,destinationLocationId:null,movementType:'ISSUE',quantity:line.quantity,status:'POSTED',postedAt:now,referenceType:PACKING_MATERIAL_REFERENCE,referenceId:postingId,description:'Packing materials / '+m.id},select:{id:true}});evidenceLines.push({...line,movementId:move.id});}
 await tx.warehousePackingMaterialPosting.create({data:{id:postingId,manifestId:m.id,postedByUserId:actor,postedAt:now,mode:cmd.mode,note:cmd.note,evidence:{version:1,confirmationId:c.id,lines:evidenceLines}}});
 await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_PACKING_MATERIALS_POSTED',entityType:'WarehousePackingManifest',entityId:m.id,details:{postingId,mode:cmd.mode,order:order.orderNumber,note:cmd.note,lines:evidenceLines}}});return {id:m.id,postingId,mode:cmd.mode};
 });}
/** Unpack and cancel, retaining the physical verification and all consumed material issues. */
export async function reversePackingManifest(actor:string,raw:unknown){const cmd=parseReverseCommand(raw);return serial(async tx=>{
 await authorize(tx,actor,PACKING_REVERSE);const {order,m,c,holds}=await confirmed(tx,actor,cmd.order,cmd.manifestId);
 const changed=await tx.warehousePackingManifest.updateMany({where:{id:m.id,salesOrderId:order.id,status:'DRAFT',physicalConfirmation:{isNot:null}},data:{status:'CANCELLED',cancelledAt:new Date(),cancelledByUserId:actor,cancelNote:cmd.note}});if(changed.count!==1)return fail('سند هم‌زمان تغییر کرده است.');
 for(const h of holds){const result=await tx.stockReservation.updateMany({where:{id:h.id,isActive:true,referenceType:PACKING_RESERVATION,referenceId:h.referenceId,itemId:h.itemId,batchId:h.batchId,locationId:h.locationId,quantity:h.quantity},data:{isActive:false}});if(result.count!==1)return fail('رزرو تکمیلی تغییر کرده است.');}
 await tx.auditLog.create({data:{actorUserId:actor,action:'WAREHOUSE_PACKING_PHYSICAL_REVERSED',entityType:'WarehousePackingManifest',entityId:m.id,details:{order:order.orderNumber,confirmationId:c.id,materialPostingId:m.materialPosting?.id??null,releasedReservationIds:holds.map(h=>h.id),noAutomaticMaterialReturn:true,unpacked:true,note:cmd.note}}});return {id:m.id,status:'CANCELLED'};
 });}
