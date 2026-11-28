import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { PACKING_VIEW,PackingReadinessError,PACKING_LIMIT } from './packing-readiness-policy';
import { PACKING_MANIFEST_VIEW,PACKING_RESERVATION,MAX_PACKAGES } from './packing-manifest-policy';
import { verifyCurrentAllocation } from './packing-confirmation-policy';
import { PACKING_MATERIAL_REFERENCE,verifyConfirmedEvidence,MAX_MATERIAL_LINES } from './packing-material-policy';
import { readPackingReadinessInTransaction } from './packing-readiness-service';
import { parseDispatchQuery,planDispatch,verifyDispatchMaterials,type DispatchBatch } from './dispatch-plan-policy';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const holdSelect={id:true,itemId:true,batchId:true,locationId:true,quantity:true,referenceType:true,referenceId:true,isActive:true} as const;
const movementSelect={id:true,itemId:true,batchId:true,sourceLocationId:true,destinationLocationId:true,quantity:true,movementType:true,status:true,referenceType:true,referenceId:true,postedAt:true} as const;
function bound(n:number,max:number){if(n>max)return fail('تعداد شواهد حواله از سقف مجاز بیشتر است.',422);}
export async function readDispatchPlan(actor:string,order:string){
 const q=parseDispatchQuery(new URLSearchParams({order}));
 return prisma.$transaction(tx=>readDispatchPlanInTransaction(tx,actor,q.order),{isolationLevel:'RepeatableRead',timeout:30000});
}
/** All evidence belongs to one snapshot. For a future write, call this again inside its serializable transaction. */
export async function readDispatchPlanInTransaction(tx:Prisma.TransactionClient,actor:string,orderNumber:string){
 for(const permission of [...PACKING_VIEW,PACKING_MANIFEST_VIEW]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))return fail('مجوز سراسری مشاهده حواله لازم است.',403);}
 const now=new Date();
 const order=await tx.salesOrder.findUnique({where:{orderNumber},select:{id:true,orderNumber:true,status:true,deliveries:{take:1,select:{id:true}},lines:{take:11,select:{id:true,itemId:true}}}});
 if(!order||order.orderNumber!==orderNumber)return fail('سفارش یافت نشد.',404);
 if(order.deliveries.length||!['CONFIRMED','IN_PRODUCTION'].includes(order.status)||!order.lines.length||order.lines.length>10)return fail('سفارش دارای سابقه حواله یا وضعیت نامعتبر است؛ بررسی دستی لازم است.');
 const records=await tx.warehousePackingManifest.findMany({where:{salesOrderId:order.id,status:'DRAFT'},take:2,select:{id:true,salesOrderId:true,createdAt:true,createdByUserId:true,physicalConfirmation:{select:{id:true,verifiedByUserId:true,verifiedAt:true,note:true,evidence:true}},materialPosting:{select:{id:true,postedByUserId:true,postedAt:true,mode:true,note:true,evidence:true}},packages:{take:MAX_PACKAGES+1,orderBy:{sequence:'asc'},select:{id:true,sequence:true,salesOrderLineId:true,itemId:true,batchId:true,locationId:true,quantity:true,initialQuantity:true,producedQuantity:true,producedReservationId:true,item:{select:{sku:true}},batch:{select:{batchNumber:true}},location:{select:{name:true,warehouse:{select:{name:true}}}}}}}});
 const m=records[0],c=m?.physicalConfirmation,p=m?.materialPosting;
 if(records.length!==1||!m||m.salesOrderId!==order.id||!c||!p||!m.createdByUserId||!c.verifiedByUserId||m.createdByUserId===c.verifiedByUserId||![m.createdAt,c.verifiedAt,now].every(d=>Number.isFinite(+d))||+c.verifiedAt<+m.createdAt||+c.verifiedAt>+now||!m.packages.length||m.packages.length>MAX_PACKAGES)return fail('سند فعال با تأیید فیزیکی مستقل و ثبت قطعی اقلام لازم است.');
 const packages=m.packages.map(v=>({id:v.id,sequence:v.sequence,salesOrderLineId:v.salesOrderLineId,itemId:v.itemId,batchId:v.batchId,locationId:v.locationId,quantity:v.quantity.toString(),initialQuantity:v.initialQuantity.toString(),producedQuantity:v.producedQuantity.toString(),producedReservationId:v.producedReservationId}));
 if(packages.some(p=>!order.lines.some(l=>l.id===p.salesOrderLineId&&l.itemId===p.itemId)))return fail('بسته متعلق به ردیف سفارش نیست.');
 const [rawHolds,rawMaterials]=await Promise.all([
 tx.stockReservation.findMany({where:{isActive:true,OR:[{referenceType:'SALES_ORDER_LINE',referenceId:{in:order.lines.map(l=>l.id)}},{referenceType:PACKING_RESERVATION,referenceId:{in:packages.map(p=>p.id)}}]},take:PACKING_LIMIT+MAX_PACKAGES+1,select:holdSelect}),
 tx.stockMovement.findMany({where:{referenceType:PACKING_MATERIAL_REFERENCE,referenceId:p.id},take:MAX_MATERIAL_LINES+1,select:movementSelect})]);
 bound(rawHolds.length,PACKING_LIMIT+MAX_PACKAGES);bound(rawMaterials.length,MAX_MATERIAL_LINES);
 const holds=rawHolds.map(h=>({...h,quantity:h.quantity.toString()}));
 const holdIds=verifyConfirmedEvidence(c.evidence,orderNumber,m.id,c.note,packages,holds.filter(h=>h.referenceType===PACKING_RESERVATION));
 const materials=verifyDispatchMaterials({order:orderNumber,manifestId:m.id,confirmationId:c.id,verifiedAt:c.verifiedAt,createdByUserId:m.createdByUserId,posting:p,movements:rawMaterials.map(v=>({...v,quantity:v.quantity.toString()})),now});
 const coverage=(await readPackingReadinessInTransaction(tx,actor,{order:orderNumber},holdIds)).detail;if(!coverage||coverage.orderNumber!==orderNumber)return fail('پوشش معتبر سفارش یافت نشد.');verifyCurrentAllocation(coverage,packages);
 const batchIds=[...new Set(packages.map(p=>p.batchId))],itemIds=[...new Set(packages.map(p=>p.itemId))],locationIds=[...new Set(packages.map(p=>p.locationId))];
 const [batches,balances,movements,reservations,locations,unbatched,openCounts]=await Promise.all([
 tx.batch.findMany({where:{id:{in:batchIds}},take:MAX_PACKAGES+1,select:{id:true,itemId:true,qualityStatus:true,expiryDate:true,item:{select:{baseUnit:true,itemType:true,isActive:true}}}}),
 tx.stockBalance.findMany({where:{batchId:{in:batchIds}},take:1001,select:{id:true,itemId:true,batchId:true,locationId:true,status:true,quantity:true}}),
 tx.stockMovement.findMany({where:{batchId:{in:batchIds},status:'POSTED'},take:5001,select:movementSelect}),
 tx.stockReservation.findMany({where:{batchId:{in:batchIds},isActive:true},take:2001,select:holdSelect}),
 tx.stockLocation.findMany({where:{id:{in:locationIds}},take:MAX_PACKAGES+1,select:{id:true,isActive:true,warehouse:{select:{isActive:true}}}}),
 tx.stockReservation.count({where:{itemId:{in:itemIds},batchId:null,isActive:true}}),
 tx.warehouseStockCount.count({where:{batchId:{in:batchIds},status:{in:['OPEN','SUBMITTED']}}})]);
 bound(batches.length,MAX_PACKAGES);bound(balances.length,1000);bound(movements.length,5000);bound(reservations.length,2000);bound(locations.length,MAX_PACKAGES);
 if(unbatched||openCounts||batches.length!==batchIds.length||locations.length!==locationIds.length||batches.some(b=>!batchIds.includes(b.id)||!b.item.isActive||b.item.itemType!=='FINISHED_GOOD'||b.item.baseUnit!=='PIECE')||locations.some(l=>!locationIds.includes(l.id))||[balances,movements,reservations].some(rows=>rows.some(r=>!batchIds.includes(r.batchId??''))))return fail('شمارش باز، رزرو بدون بچ یا هویت نامعتبر کالا وجود دارد.');
 const source:DispatchBatch[]=batches.map(b=>({batchId:b.id,itemId:b.itemId,unit:b.item.baseUnit,qualityStatus:b.qualityStatus,expiryDate:b.expiryDate,locations:locations.map(l=>({id:l.id,active:l.isActive&&l.warehouse.isActive})),balances:balances.filter(r=>r.batchId===b.id).map(r=>({...r,quantity:r.quantity.toString()})),movements:movements.filter(r=>r.batchId===b.id).map(r=>({...r,quantity:r.quantity.toString(),postedAt:r.postedAt?.toISOString()??null})),reservations:reservations.filter(r=>r.batchId===b.id).map(r=>({...r,quantity:r.quantity.toString()}))}));
 const positions=planDispatch(packages,holds,source,now);
 return {status:'READY_FOR_DISPATCH_REVIEW' as const,order:orderNumber,manifestId:m.id,checkedAt:now.toISOString(),packageCount:packages.length,materials,positions:positions.map(v=>{const row=m.packages.find(p=>p.itemId===v.itemId&&p.batchId===v.batchId&&p.locationId===v.locationId)!;return {...v,sku:row.item.sku,batchNumber:row.batch.batchNumber,locationName:row.location.warehouse.name+' / '+row.location.name};})};
}
