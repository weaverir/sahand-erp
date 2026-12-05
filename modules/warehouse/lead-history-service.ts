import 'server-only';
import {prisma} from '@/libs/prisma';
import {checkPermission} from '@/modules/permissions/access-control';
import {PREVENTIVE_ACTION,PREVENTIVE_ENTITY,PREVENTIVE_ID,PreventiveMrpError,parsePreventiveRegistry} from './preventive-mrp-config';
import {LEAD_HISTORY_DAYS,LEAD_HISTORY_LIMIT,learnSupplyLeadHistory} from './lead-history-policy';
const grants=['production.work_order.view','warehouse.stock.view','items.items.view','warehouse.purchase_request.view','warehouse.purchase_order.view','warehouse.goods_receipt.view'] as const;
const ident=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
/** Read-only analysis on demand; never runs inside the existing notification polling loop. */
export async function readSupplyLeadHistory(actor:string,itemId:unknown,locationId:unknown){
 if(!ident(itemId)||!ident(locationId))throw new PreventiveMrpError('کالا یا محل نامعتبر است.',400);
 return prisma.$transaction(async tx=>{
  for(const permission of grants){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||g.isSystemAdmin||!g.scopes.includes('ALL'))throw new PreventiveMrpError('مجوز سراسری مشاهده تولید، کالا، موجودی، خرید و رسید لازم است.',403);}
  const now=new Date(),since=new Date(+now-LEAD_HISTORY_DAYS*86400000);
  const settings=await tx.auditLog.findFirst({where:{entityType:PREVENTIVE_ENTITY,entityId:PREVENTIVE_ID,action:PREVENTIVE_ACTION},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{details:true}});
  const profile=(settings?parsePreventiveRegistry(settings.details):[]).find(p=>p.itemId===itemId&&p.locationId===locationId);
  if(!profile)throw new PreventiveMrpError('سیاست تأمین فعال یافت نشد.',404);
  const [item,location]=await Promise.all([tx.item.findUnique({where:{id:itemId},select:{name:true,sku:true,baseUnit:true,isActive:true}}),tx.stockLocation.findUnique({where:{id:locationId},select:{name:true,isActive:true,warehouse:{select:{isActive:true,name:true}}}})]);
  if(!item?.isActive||item.baseUnit!==profile.unit||!location?.isActive||!location.warehouse.isActive)throw new PreventiveMrpError('کالا یا محل فعال و معتبر نیست.',409);
  const orders=await tx.warehousePurchaseOrder.findMany({where:{status:'APPROVED',decidedAt:{gte:since,lte:now},request:{itemId}},orderBy:[{decidedAt:'asc'},{requestId:'asc'}],take:LEAD_HISTORY_LIMIT+1,select:{requestId:true,status:true,revision:true,unit:true,quantity:true,createdByUserId:true,decidedByUserId:true,createdAt:true,decidedAt:true,request:{select:{id:true,status:true,revision:true,requestedByUserId:true,decidedByUserId:true,createdAt:true,decidedAt:true,unit:true,quantity:true,itemId:true,supplierId:true,itemSku:true,supplierCode:true,item:{select:{sku:true,isActive:true,baseUnit:true}},supplier:{select:{code:true,isActive:true}}}},receipts:{where:{status:'POSTED'},take:51,orderBy:{id:'asc'},select:{id:true,status:true,supplierId:true,purchaseReceiptCreatedByUserId:true,lines:{take:31,orderBy:{id:'asc'},select:{id:true,itemId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true,batchNumber:true}}}}}}}});
  const result=(movements:Parameters<typeof learnSupplyLeadHistory>[2],quality:Parameters<typeof learnSupplyLeadHistory>[3])=>({asOf:now.toISOString(),since:since.toISOString(),item:item.name,sku:item.sku,location:location.name,warehouse:location.warehouse.name,unit:profile.unit,...learnSupplyLeadHistory(profile,orders,movements,quality,now)});
  // Avoid huge IN predicates or treating truncated evidence as complete.
  if(orders.length>LEAD_HISTORY_LIMIT||orders.some(o=>o.receipts.length>50||o.receipts.some(r=>r.lines.length>30)))return result([],[]);
  const receipts=orders.flatMap(o=>o.receipts),receiptIds=receipts.map(r=>r.id),batchIds=[...new Set(receipts.flatMap(r=>r.lines.flatMap(l=>l.batchId?[l.batchId]:[])))];
  if(receiptIds.length>1500||batchIds.length>3000)throw new PreventiveMrpError('سقف بررسی تاریخچه تأمین تکمیل شد؛ نتیجه جزئی ارائه نمی‌شود.',409);
  const movements=receiptIds.length?await tx.stockMovement.findMany({where:{referenceType:'GOODS_RECEIPT',referenceId:{in:receiptIds}},take:3001,select:{id:true,referenceId:true,itemId:true,batchId:true,quantity:true,description:true,movementType:true,status:true,sourceLocationId:true,destinationLocationId:true,postedAt:true}}):[];
  const quality=batchIds.length?await tx.auditLog.findMany({where:{entityType:'Batch',action:'WAREHOUSE_QUALITY_DECIDED',entityId:{in:batchIds}},take:3001,select:{entityId:true,createdAt:true,details:true}}):[];
  // Prisma keeps nullable column types even after an `in` predicate.
  // Refuse inconsistent audit evidence rather than inventing a batch identity.
  const verifiedQuality=quality.map(q=>{
   if(!ident(q.entityId))throw new PreventiveMrpError('شناسه بچ در سابقه کنترل کیفیت نامعتبر است.',409);
   return {...q,entityId:q.entityId};
  });
  return result(movements,verifiedQuality);
 },{isolationLevel:'RepeatableRead',timeout:20000});
}
