import 'server-only';
import { prisma } from '@/libs/prisma';
import { checkPermission } from '@/modules/permissions/access-control';
import { DeskError } from '../sales/order-policy';
import { MRP_PURCHASE_GRANTS } from './mrp-purchase-policy';
import { PURCHASE_APPROVE } from './purchase-request-policy';
import { parseCloseSupplyCycle,supplyCycleClosure } from './supply-purchase-cycle-policy';
export async function closeSupplyPurchaseCycle(actor:string,raw:unknown){
  const c=parseCloseSupplyCycle(raw);
  try{return await prisma.$transaction(async tx=>{
    for(const permission of [...MRP_PURCHASE_GRANTS,PURCHASE_APPROVE]){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes('ALL'))throw new DeskError('مجوز سراسری تأیید خرید و مشاهده تأمین لازم است.',403);}
    const r=await tx.warehousePurchaseRequest.findUnique({where:{id:c.requestId},select:{id:true,productionSupplyRequestId:true,supplyCycleClosedAt:true,itemId:true,supplierId:true,itemSku:true,supplierCode:true,unit:true,quantity:true,status:true,revision:true,requestedByUserId:true,decidedByUserId:true,createdAt:true,decidedAt:true,item:{select:{sku:true,baseUnit:true,isActive:true}},supplier:{select:{code:true,isActive:true}},order:{select:{requestId:true,status:true,revision:true,unit:true,quantity:true,createdByUserId:true,decidedByUserId:true,createdAt:true,decidedAt:true,receipts:{where:{status:{in:['DRAFT','POSTED']}},take:501,select:{id:true,supplierId:true,status:true,purchaseReceiptCreatedByUserId:true,lines:{take:31,select:{itemId:true,quantity:true}}}}}}}});
    if(!r)throw new DeskError('درخواست خرید یافت نشد.',404);
    const now=new Date(),evidence=supplyCycleClosure(r,actor,c.supplyId,now);
    const result=await tx.warehousePurchaseRequest.updateMany({where:{id:r.id,productionSupplyRequestId:c.supplyId,status:'APPROVED',revision:2,supplyCycleClosedAt:null},data:{supplyCycleClosedAt:now,supplyCycleClosedByUserId:actor,supplyCycleCloseNote:c.note}});
    if(result.count!==1)throw new DeskError('چرخه هم‌زمان تغییر کرده است.');
    await tx.auditLog.create({data:{actorUserId:actor,action:'SUPPLY_PURCHASE_CYCLE_CLOSED',entityType:'WarehousePurchaseRequest',entityId:r.id,details:{supplyId:c.supplyId,note:c.note,...evidence,closedAt:now.toISOString(),quantity:r.quantity.toString(),unit:r.unit}}});
    return {id:r.id,closedAt:now.toISOString(),reason:evidence.reason};
  },{isolationLevel:'Serializable',timeout:20000});}catch(e){if(e&&typeof e==='object'&&'code' in e&&e.code==='P2034')throw new DeskError('تغییر هم‌زمان؛ صفحه را دوباره بررسی کنید.');throw e;}
}
