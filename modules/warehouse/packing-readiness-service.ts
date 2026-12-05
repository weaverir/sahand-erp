import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { assessPacking, packingBasis, PackingReadinessError, PACKING_VIEW, PACKING_LIMIT, type Candidate, type Hold, type Receipt } from './packing-readiness-policy';
const fail=(message:string,status=409):never=>{throw new PackingReadinessError(message,status);};
const holdSelect={id:true,itemId:true,batchId:true,locationId:true,quantity:true,referenceType:true,referenceId:true,isActive:true} as const;
function limit(n:number,max=PACKING_LIMIT){if(n>max)fail('تعداد شواهد از سقف گزارش بیشتر است؛ گزارش ناقص صادر نمی‌شود.',422);}
async function authorize(tx:Prisma.TransactionClient,actor:string){for(const permission of PACKING_VIEW){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))fail('مجوز سراسری انبار، کالا، فروش و تولید لازم است.',403);}}
export async function readPackingReadiness(actor:string,query:{order:string|null}){
 return prisma.$transaction(tx=>readPackingReadinessInTransaction(tx,actor,query),{isolationLevel:'RepeatableRead',timeout:20000});
}
export async function readPackingReadinessInTransaction(tx:Prisma.TransactionClient,actor:string,query:{order:string|null},verifiedPackingHoldIds:readonly string[]=[]){
  await authorize(tx,actor);
  const now=new Date(),checkedAt=now.toISOString();
  if(!query.order){const orders=await tx.salesOrder.findMany({where:{status:{in:['CONFIRMED','IN_PRODUCTION']},productionReview:{is:{release:{isNot:null}}},deliveries:{none:{status:{not:'CANCELLED'}}}},take:50,orderBy:[{orderDate:'desc'},{id:'asc'}],select:{orderNumber:true}});return {checkedAt,orders,detail:null};}
  const order=await tx.salesOrder.findUnique({where:{orderNumber:query.order},select:{id:true,orderNumber:true,status:true,productionReview:{select:{stage:true,revision:true,release:{select:{evidence:true}}}},deliveries:{where:{status:{not:'CANCELLED'}},take:1,select:{id:true}},lines:{take:11,orderBy:{lineNumber:'asc'},select:{id:true,itemId:true,quantity:true,item:{select:{sku:true,name:true,isActive:true,itemType:true,baseUnit:true}},workOrders:{take:11,select:{id:true,orderNumber:true,salesOrderLineId:true,plannedQuantity:true,status:true,bomVersionId:true,routingVersionId:true,productProfile:{select:{itemId:true}}}}}}}});
  if(!order)return fail('سفارش یافت نشد.',404);
  if(!['CONFIRMED','IN_PRODUCTION'].includes(order.status)||order.productionReview?.stage!=='SCHEDULE_PROPOSED'||order.productionReview.revision!==3||!order.productionReview.release||order.deliveries.length)return fail('سفارش آزادسازی معتبر ندارد یا قبلاً سند تحویل فعال داشته است.');
  const evidence=order.productionReview.release.evidence;
  const lines=order.lines.map(l=>({id:l.id,itemId:l.itemId,quantity:l.quantity.toString(),unit:l.item.baseUnit,active:l.item.isActive,itemType:l.item.itemType}));
  const works=order.lines.flatMap(l=>l.workOrders.map(w=>({id:w.id,lineId:w.salesOrderLineId??'',itemId:w.productProfile.itemId,number:w.orderNumber,quantity:w.plannedQuantity.toString(),bomVersionId:w.bomVersionId,routingVersionId:w.routingVersionId,status:w.status})));
  packingBasis(lines,works,evidence);
  const itemIds=lines.map(l=>l.itemId),lineIds=lines.map(l=>l.id),workIds=works.map(w=>w.id);
  const [rawHolds,rawReceipts]=await Promise.all([
   tx.stockReservation.findMany({where:{isActive:true,OR:[{itemId:{in:itemIds}},{referenceType:'SALES_ORDER_LINE',referenceId:{in:lineIds}}]},take:PACKING_LIMIT+1,select:holdSelect}),
   tx.productionFinishedReceipt.findMany({where:{kit:{workOrderId:{in:workIds}}},take:PACKING_LIMIT+1,select:{id:true,kitId:true,itemId:true,batchId:true,destinationLocationId:true,quantity:true,status:true,requestedByUserId:true,receivedByUserId:true,inspectedByUserId:true,receivedAt:true,inspectedAt:true,kit:{select:{workOrderId:true,status:true,targetFinishedPieces:true}},finalHandoff:{select:{kitId:true,status:true,outputUnit:true,goodQuantity:true}}}}),
  ]);limit(rawHolds.length);limit(rawReceipts.length);
  const holds:Hold[]=rawHolds.map(h=>({...h,quantity:h.quantity.toString()}));
  const receipts:Receipt[]=rawReceipts.map(r=>({id:r.id,kitId:r.kitId,workOrderId:r.kit.workOrderId,itemId:r.itemId,batchId:r.batchId,locationId:r.destinationLocationId,quantity:r.quantity.toString(),status:r.status,kitStatus:r.kit.status,kitTarget:r.kit.targetFinishedPieces,requester:r.requestedByUserId,receiver:r.receivedByUserId,inspector:r.inspectedByUserId,receivedAt:r.receivedAt,inspectedAt:r.inspectedAt,handoffKitId:r.finalHandoff.kitId,handoffStatus:r.finalHandoff.status,handoffUnit:r.finalHandoff.outputUnit,handoffGood:r.finalHandoff.goodQuantity?.toString()??null}));
  const batchIds=[...new Set([...holds.filter(h=>h.referenceType==='SALES_ORDER_LINE'&&lineIds.includes(h.referenceId)).map(h=>h.batchId),...receipts.filter(r=>r.status==='APPROVED').map(r=>r.batchId)].filter((id):id is string=>!!id))];limit(batchIds.length);
  const [bs,balances,moves,batchHolds]=await Promise.all([
   tx.batch.findMany({where:{id:{in:batchIds}},take:PACKING_LIMIT+1,select:{id:true,itemId:true,batchNumber:true,qualityStatus:true,expiryDate:true,finishedReceipt:{select:{id:true,itemId:true,kitId:true,batchId:true,destinationLocationId:true,quantity:true,status:true,requestedByUserId:true,receivedByUserId:true,inspectedByUserId:true,receivedAt:true,inspectedAt:true,kit:{select:{id:true,qrCode:true,status:true,targetFinishedPieces:true,workOrder:{select:{productProfile:{select:{itemId:true}}}}}},finalHandoff:{select:{kitId:true,status:true,outputUnit:true,goodQuantity:true}}}}}}),
   tx.stockBalance.findMany({where:{batchId:{in:batchIds}},take:1001,select:{id:true,itemId:true,batchId:true,locationId:true,status:true,quantity:true}}),
   tx.stockMovement.findMany({where:{batchId:{in:batchIds},status:'POSTED'},take:5001,select:{id:true,itemId:true,batchId:true,sourceLocationId:true,destinationLocationId:true,movementType:true,status:true,quantity:true,postedAt:true,referenceType:true,referenceId:true}}),
   tx.stockReservation.findMany({where:{batchId:{in:batchIds},isActive:true},take:PACKING_LIMIT+1,select:holdSelect}),
  ]);limit(bs.length);limit(balances.length,1000);limit(moves.length,5000);limit(batchHolds.length);
  if(bs.length!==batchIds.length||balances.some(b=>!batchIds.includes(b.batchId??''))||moves.some(m=>!batchIds.includes(m.batchId??''))||batchHolds.some(h=>!batchIds.includes(h.batchId??'')))return fail('هویت بچ‌های سفارش نامعتبر است.');
  const locIds=[...new Set([...balances.map(b=>b.locationId),...batchHolds.map(h=>h.locationId),...moves.flatMap(m=>[m.sourceLocationId,m.destinationLocationId]).filter((id):id is string=>!!id)])];limit(locIds.length);
  const locs=await tx.stockLocation.findMany({where:{id:{in:locIds}},take:PACKING_LIMIT+1,select:{id:true,name:true,isActive:true,warehouse:{select:{name:true,isActive:true}}}});limit(locs.length);
  if(locs.length!==locIds.length)return fail('محل انبار یافت نشد.');
  const locations=locs.map(l=>({id:l.id,active:l.isActive&&l.warehouse.isActive,name:l.warehouse.name+' / '+l.name}));
  const batches:Candidate[]=bs.map(({finishedReceipt:r,...b})=>({...b,sourceReceipt:r?{...r,quantity:r.quantity.toString(),finalHandoff:{...r.finalHandoff,goodQuantity:r.finalHandoff.goodQuantity?.toString()??null}}:null,balances:balances.filter(v=>v.batchId===b.id).map(v=>({...v,quantity:v.quantity.toString()})),movements:moves.filter(v=>v.batchId===b.id).map(v=>({...v,quantity:v.quantity.toString(),postedAt:v.postedAt?.toISOString()??null})),reservations:batchHolds.filter(v=>v.batchId===b.id).map(v=>({...v,quantity:v.quantity.toString()})),locations}));
  const result=assessPacking({lines,works,evidence,holds,receipts,batches,now},verifiedPackingHoldIds);
  return {checkedAt,orders:[],detail:{orderNumber:order.orderNumber,status:result.status,rows:result.rows.map(row=>{const item=order.lines.find(l=>l.id===row.lineId)!.item;return {...row,sku:item.sku,name:item.name};})}};
}

