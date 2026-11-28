import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { parseSupplyId } from './production-supply-progress-policy';
import { loadSupplyProgress } from './production-supply-progress-service';
import { actPurchase } from './purchase-request-service';
import { PURCHASE_CREATE } from './purchase-request-policy';
import { parseSupplyPurchase, parseSupplySupplierSearch, supplyPurchaseBlock, validateSupplyPurchase } from './production-supply-purchase-policy';

async function activeLink(tx:Prisma.TransactionClient,id:string){
  return tx.warehousePurchaseRequest.findFirst({where:{productionSupplyRequestId:id,supplyCycleClosedAt:null,status:{in:['PENDING','APPROVED']}},select:{id:true,status:true,requestedByUserId:true}});
}
export async function readSupplyPurchaseContext(actor:string,rawId:unknown,rawSearch:unknown){
  const id=parseSupplyId(rawId),search=parseSupplySupplierSearch(rawSearch);
  return prisma.$transaction(async tx=>{
    const progress=await loadSupplyProgress(tx,actor,id);
    const grant=await checkPermission({userId:actor,permission:PURCHASE_CREATE},tx);
    const canCreate=grant.allowed&&grant.scopes.includes('ALL');
    const link=await activeLink(tx,id);
    const closeGrant=await checkPermission({userId:actor,permission:"warehouse.purchase_request.approve"},tx);
    const canClose=closeGrant.allowed&&closeGrant.scopes.includes("ALL")&&link?.status==="APPROVED"&&link.requestedByUserId!==actor;
    const history=await tx.warehousePurchaseRequest.findMany({where:{productionSupplyRequestId:id},orderBy:[{createdAt:'desc'},{id:'asc'}],take:11,select:{id:true,quantity:true,status:true,supplierCode:true,createdAt:true,supplyCycleClosedAt:true,supplyCycleCloseNote:true}});
    const block=supplyPurchaseBlock(progress,Boolean(link));
    const suppliers=canCreate&&!block?await tx.supplier.findMany({where:{isActive:true,...(search?{OR:[{code:{contains:search,mode:'insensitive' as const}},{name:{contains:search,mode:'insensitive' as const}}]}:{})},orderBy:[{name:'asc'},{id:'asc'}],take:101,select:{code:true,name:true}}):[];
    return {progress,canCreate,canClose,block,activeId:link?.id??null,history:history.slice(0,10).map(r=>({...r,quantity:r.quantity.toString(),createdAt:r.createdAt.toISOString(),supplyCycleClosedAt:r.supplyCycleClosedAt?.toISOString()??null})),moreHistory:history.length>10,suppliers:suppliers.slice(0,100),moreSuppliers:suppliers.length>100,search};
  },{isolationLevel:'RepeatableRead',timeout:20000});
}
export async function createSupplyPurchase(actor:string,raw:unknown){
  const {supplyId,input}=parseSupplyPurchase(raw);
  // All reads, validation and writes are inside the existing purchase transaction.
  return actPurchase(actor,input,undefined,{id:supplyId,validate:async(tx,command,itemId,unit)=>{
    const progress=await loadSupplyProgress(tx,actor,supplyId);
    const link=await activeLink(tx,supplyId);
    validateSupplyPurchase(progress,command,itemId,unit,Boolean(link));
    return {requiredBy:progress.requiredBy,orderNumber:progress.orderNumber,initialShortage:progress.initialShortage,required:progress.required,reserved:progress.reserved,issued:progress.issued,outstanding:progress.outstanding,free:progress.free,shortage:progress.shortage,requestedQuantity:command.quantity,asOf:progress.asOf};
  }});
}
