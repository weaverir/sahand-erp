import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { DeskError } from '../sales/order-policy';
import { SUPPLY_VIEW, type parseSupplyQuery } from './production-supply-policy';
export async function readProductionSupply(actor:string,q:ReturnType<typeof parseSupplyQuery>){
  return prisma.$transaction(async tx=>{
    for(const permission of SUPPLY_VIEW){const grant=await checkPermission({userId:actor,permission},tx);if(!grant.allowed||!grant.scopes.includes('ALL'))throw new DeskError('مجوز سراسری لازم است.',403);}
    const where:Prisma.ProductionSupplyRequestWhereInput=q.q?{OR:[{itemSku:{contains:q.q,mode:'insensitive'}},{itemName:{contains:q.q,mode:'insensitive'}},{release:{review:{salesOrder:{orderNumber:{contains:q.q,mode:'insensitive'}}}}},{stockWorkOrder:{orderNumber:{contains:q.q,mode:'insensitive'}}}]}:{};
    const rows=await tx.productionSupplyRequest.findMany({where,orderBy:[{requiredBy:'asc'},{createdAt:'asc'},{id:'asc'}],skip:(q.page-1)*30,take:31,select:{id:true,itemSku:true,itemName:true,unit:true,quantity:true,requiredQuantity:true,coveredQuantity:true,requiredBy:true,createdAt:true,stockWorkOrder:{select:{orderNumber:true}},location:{select:{name:true,code:true,warehouse:{select:{name:true}}}},release:{select:{review:{select:{salesOrder:{select:{orderNumber:true}}}}}}}});
    return {rows:rows.slice(0,30).map(r=>({id:r.id,sku:r.itemSku,name:r.itemName,unit:r.unit,quantity:r.quantity.toString(),required:r.requiredQuantity.toString(),covered:r.coveredQuantity.toString(),requiredBy:r.requiredBy.toISOString().slice(0,10),createdAt:r.createdAt.toISOString(),location:r.location.name,warehouse:r.location.warehouse.name,origin:r.stockWorkOrder?"STOCK_PRODUCTION" as const:"SALES" as const,orderNumber:r.release?.review.salesOrder.orderNumber??r.stockWorkOrder?.orderNumber??"مرجع نامعتبر"})),hasNext:rows.length>30};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
