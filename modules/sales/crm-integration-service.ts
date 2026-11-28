import 'server-only';
import { prisma } from '@/libs/prisma';
import type { Prisma } from '@/generated/prisma/client';
import { checkPermission } from '@/modules/permissions/access-control';
import { createSalesIntake, loadProductionTimeline } from './order-service';
import { DeskError } from './order-policy';
import { parseCrmIntake, crmPayloadHash } from './crm-integration-policy';

export async function requireCrmActor(tx:Prisma.TransactionClient,actor:string,create:boolean){
  const user=await tx.user.findUnique({where:{id:actor},select:{isActive:true,accessLevel:true}});
  if(!user?.isActive||user.accessLevel!=='ERP')throw new DeskError('CRM account unavailable.',403);
  for(const permission of create?['sales.sales_order.view','sales.sales_order.create']:['sales.sales_order.view']){
    const grant=await checkPermission({userId:actor,permission},tx);
    if(!grant.allowed||!grant.scopes.includes('ALL'))throw new DeskError('CRM account permission denied.',403);
  }
}
export async function receiveCrmOrder(actor:string,raw:unknown){
  const input=parseCrmIntake(raw),payloadHash=crmPayloadHash(input);
  for(let attempt=0;attempt<3;attempt++){
    try{return await prisma.$transaction(async tx=>{
      await requireCrmActor(tx,actor,true);
      const existing=await tx.crmOrderIntake.findUnique({where:{externalReference:input.reference},select:{payloadHash:true,review:{select:{salesOrder:{select:{orderNumber:true}}}}}});
      if(existing){
        if(existing.payloadHash!==payloadHash)throw new DeskError('Reference already used for a different order.',409);
        return {externalReference:input.reference,orderNumber:existing.review.salesOrder.orderNumber,replayed:true};
      }
      const order=await createSalesIntake(tx,actor,input,'CRM_API');
      await tx.crmOrderIntake.create({data:{externalReference:input.reference,salesOrderId:order.id,payloadHash}});
      return {externalReference:input.reference,orderNumber:order.orderNumber,replayed:false};
    },{isolationLevel:'Serializable',timeout:15000});}catch(e){
      const code=e&&typeof e==='object'&&'code' in e?e.code:null;
      if(code!=='P2002'&&code!=='P2034')throw e;
      if(attempt===2)throw new DeskError('Concurrent intake. Retry the identical request.',409);
    }
  }
  throw new DeskError('Concurrent intake.',409);
}
export async function readCrmOrder(actor:string,externalReference:string){
  return prisma.$transaction(async tx=>{
    await requireCrmActor(tx,actor,false);
    const link=await tx.crmOrderIntake.findUnique({where:{externalReference},select:{review:{select:{salesOrderId:true,stage:true,revision:true,proposedStart:true,proposedDelivery:true,release:{select:{createdAt:true,evidence:true}},salesOrder:{select:{orderNumber:true,status:true,requestedDeliveryDate:true,lines:{select:{id:true,itemId:true,quantity:true,item:{select:{baseUnit:true}}}}}}}}}});
    if(!link)throw new DeskError('CRM order not found.',404);
    const r=link.review,now=new Date();
    const timeline=await loadProductionTimeline(tx,r,now);
    const date=(d:Date|null)=>d?.toISOString().slice(0,10)??null;
    // Deliberate allow-list: no internal IDs, staff, notes, prices, quantities, QR or raw evidence.
    return {externalReference,orderNumber:r.salesOrder.orderNumber,stage:r.stage,revision:r.revision,orderStatus:r.salesOrder.status,requestedDate:date(r.salesOrder.requestedDeliveryDate),proposedStart:date(r.proposedStart),proposedDelivery:date(r.proposedDelivery),productionReleasedAt:r.release?.createdAt.toISOString()??null,productionPlanState:timeline?.state??null,recordedProductionFinish:timeline?.plannedFinish??null,confirmedCustomerDelivery:null,checkedAt:now.toISOString()};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
