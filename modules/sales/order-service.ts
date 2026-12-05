import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { DeskError, SALES_VIEW, PRODUCTION_VIEW, PRODUCTION_DECIDE, decide, parseCommand, validateQuantity, initialKitCoverage, initialFinishedAllocation, initialSupplyCount, summarizeProductionTimeline, recentTimelineEventEntries, TIMELINE_EVENT_LIMIT, type Desk, type Intake, type parseQuery } from "./order-policy";
const fail=(message:string,statusCode=409):never=>{throw new DeskError(message,statusCode);};
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const g=await checkPermission({userId:actor,permission},tx);return g.allowed&&g.scopes.includes("ALL");}
async function requireGrant(tx:Prisma.TransactionClient,actor:string,permission:string){if(!await allowed(tx,actor,permission))fail("مجوز سراسری لازم است.",403);}
async function base(tx:Prisma.TransactionClient,actor:string,desk:Desk){if(desk==='production')await requireGrant(tx,actor,'production.work_order.view');await requireGrant(tx,actor,desk==='sales'?SALES_VIEW:PRODUCTION_VIEW);}
const select={crmIntake:{select:{externalReference:true}},release:{select:{createdAt:true,evidence:true}},salesOrderId:true,stage:true,revision:true,createdByUserId:true,salesActorId:true,productionActorId:true,salesNote:true,productionNote:true,createdAt:true,salesAt:true,productionAt:true,proposedStart:true,proposedDelivery:true,salesOrder:{select:{quotationId:true,orderNumber:true,status:true,requestedDeliveryDate:true,customer:{select:{code:true,name:true}},lines:{orderBy:{lineNumber:'asc'},select:{id:true,itemId:true,quantity:true,unitPrice:true,item:{select:{sku:true,name:true,baseUnit:true}}}}}}} satisfies Prisma.SalesProductionReviewSelect;
function date(d:Date|null){return d?.toISOString().slice(0,10)??null;}
function today(){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');}
// Shared commercial projection; callers must authorize and constrain the selected order first.
export async function loadProductionTimeline(tx:Prisma.TransactionClient,selected:{salesOrderId:string;release:{evidence:unknown}|null;salesOrder:{status:string;lines:{id:string;itemId:string;quantity:{toString():string};item:{baseUnit:string}}[]}},now:Date){
    if(!selected.release||selected.salesOrder.status==='DISPATCHED')return null;
      const workOrders=await tx.workOrder.findMany({where:{salesOrderLine:{salesOrderId:selected.salesOrderId}},take:11,select:{id:true,orderNumber:true,salesOrderLineId:true,plannedQuantity:true,status:true,bomVersionId:true,routingVersionId:true,productProfile:{select:{itemId:true}},apsBaselines:{orderBy:[{revokedAt:{sort:'desc',nulls:'first'}},{approvedAt:'desc'},{id:'desc'}],take:2,select:{firstAt:true,finishAt:true,approvedAt:true,revokedAt:true,evidence:true}}}});
      return summarizeProductionTimeline(selected.release?.evidence,selected.salesOrder.lines.map(l=>({id:l.id,itemId:l.itemId,quantity:l.quantity.toString(),unit:l.item.baseUnit})),workOrders.map(o=>({...o,itemId:o.productProfile.itemId,plannedQuantity:o.plannedQuantity.toString()})),selected.salesOrder.status,now);
}
// Both intake channels use the same validation and initial workflow. Caller owns transaction.
export async function createSalesIntake(tx:Prisma.TransactionClient,actor:string,input:Intake,source:'MANUAL'|'CRM_API'){
      await requireGrant(tx,actor,'sales.sales_order.create');
      const customer=await tx.customer.findUnique({where:{code:input.customerCode},select:{id:true,isActive:true}});
      if(!customer?.isActive)return fail('مشتری فعال با این کد یافت نشد.',404);
      const orderNumber='CRM-'+input.reference;
      if(await tx.salesOrder.findUnique({where:{orderNumber},select:{id:true}}))return fail('مرجع سفارش قبلاً ثبت شده است. در کارتابل جست‌وجو کنید.');
      const items=await tx.item.findMany({where:{sku:{in:input.lines.map(l=>l.sku)},isActive:true,itemType:'FINISHED_GOOD'},select:{id:true,sku:true,baseUnit:true}});
      const lines=input.lines.map((l,i)=>{const item=items.find(x=>x.sku===l.sku);if(!item)return fail('محصول نهایی فعال یافت نشد: '+l.sku,404);return {lineNumber:i+1,itemId:item.id,quantity:validateQuantity(l.quantity,item.baseUnit),unitPrice:l.unitPrice};});
      const order=await tx.salesOrder.create({data:{orderNumber,customerId:customer.id,status:'DRAFT',requestedDeliveryDate:new Date(input.requestedDate+'T00:00:00.000Z'),lines:{create:lines},productionReview:{create:{createdByUserId:actor}}},select:{id:true}});
      await tx.auditLog.create({data:{actorUserId:actor,action:'SALES_INTAKE_CREATE',entityType:'SalesOrder',entityId:order.id,details:{orderNumber,source,lineCount:lines.length}}});
      return {id:order.id,orderNumber};
}
export async function readDesk(actor:string,desk:Desk,q:ReturnType<typeof parseQuery>){
  return prisma.$transaction(async tx=>{
    await base(tx,actor,desk);
    const [create,approve]=await Promise.all([desk==='sales'?allowed(tx,actor,'sales.sales_order.create'):false,allowed(tx,actor,desk==='sales'?'sales.sales_order.approve':PRODUCTION_DECIDE)]);
    const visibility:Prisma.SalesProductionReviewWhereInput=desk==='production'?{stage:{in:['PRODUCTION_PENDING','SCHEDULE_PROPOSED','PRODUCTION_RETURNED']}}:{};
    const where:Prisma.SalesProductionReviewWhereInput={AND:[visibility,q.stage==='ALL'?{}:{stage:q.stage},q.q?{salesOrder:{OR:[{orderNumber:{contains:q.q,mode:'insensitive'}},...(desk==='sales'?[{customer:{name:{contains:q.q,mode:'insensitive' as const}}},{customer:{code:{contains:q.q,mode:'insensitive' as const}}}]:[]),{lines:{some:{item:{sku:{contains:q.q,mode:'insensitive'}}}}}]}}:{}]};
    const [rows,selected,counts]=await Promise.all([tx.salesProductionReview.findMany({where,select,orderBy:[{createdAt:'desc'},{salesOrderId:'asc'}],skip:(q.page-1)*25,take:26}),q.id?tx.salesProductionReview.findFirst({where:{AND:[visibility,{salesOrderId:q.id}]},select}):null,tx.salesProductionReview.groupBy({by:['stage'],where:visibility,_count:{_all:true}})]);
    if(q.id&&!selected)fail('سفارش قابل مشاهده نیست.',404);
    const canViewKit=desk==='production'&&!!selected?.release&&await allowed(tx,actor,'warehouse.stock.view');
    const canPreviewRelease=desk==='production'&&selected?.stage==='SCHEDULE_PROPOSED'&&!selected.release&&selected.createdByUserId!==actor&&selected.salesActorId!==actor&&await allowed(tx,actor,'warehouse.stock.view')&&await allowed(tx,actor,'items.items.view');
    // Only the selected, released order is expanded. Existing desk grants authorize this commercial projection, not APS details.
    const timeline=selected?.release?await loadProductionTimeline(tx,selected,new Date()):null;
    const serialize=(r:typeof rows[number])=>({crmReference:r.crmIntake?.externalReference??null,releaseAt:r.release?.createdAt.toISOString()??null,initialCoverage:initialKitCoverage(r.release?.evidence),initialSupplyCount:initialSupplyCount(r.release?.evidence),initialFinished:initialFinishedAllocation(r.release?.evidence),id:r.salesOrderId,stage:r.stage,revision:r.revision,number:r.salesOrder.orderNumber,orderStatus:r.salesOrder.status,customer:desk==='sales'?r.salesOrder.customer.name:null,requested:date(r.salesOrder.requestedDeliveryDate),createdAt:r.createdAt.toISOString(),start:date(r.proposedStart),delivery:date(r.proposedDelivery),salesNote:r.salesNote,productionNote:r.productionNote,salesAt:r.salesAt?.toISOString()??null,productionAt:r.productionAt?.toISOString()??null,lines:r.salesOrder.lines.map(l=>({id:l.id,sku:l.item.sku,name:l.item.name,unit:l.item.baseUnit,quantity:l.quantity.toString(),unitPrice:desk==='sales'?l.unitPrice.toString():null})),canDecide:approve&&r.createdByUserId!==actor&&(desk==='sales'?r.stage==='SALES_PENDING'&&r.salesOrder.status==='DRAFT':r.stage==='PRODUCTION_PENDING'&&r.salesOrder.status==='CONFIRMED'&&r.salesActorId!==actor)});
    const invoiceQuotationId=desk==='sales'&&selected?.salesOrder.quotationId&&await allowed(tx,actor,'sales.quotation.view')&&await allowed(tx,actor,'sales.customer.view')&&await allowed(tx,actor,'items.items.view')?selected.salesOrder.quotationId:null;
    return {invoiceQuotationId,timeline,rows:rows.slice(0,25).map(serialize),selected:selected?serialize(selected):null,counts:counts.map(c=>({stage:c.stage,count:c._count._all})),hasNext:rows.length>25,create,canPreviewRelease,canViewKit};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
export async function actDesk(actor:string,desk:Desk,raw:unknown){
  const input=parseCommand(raw);
  try{return await prisma.$transaction(async tx=>{
    await base(tx,actor,desk);
    if(input.action==='CREATE'){
      if(desk!=='sales')return fail('ثبت فقط در فروش مجاز است.',403);
      const order=await createSalesIntake(tx,actor,input,'MANUAL');
      return {id:order.id,stage:'SALES_PENDING'};
    }
    await requireGrant(tx,actor,desk==='sales'?'sales.sales_order.approve':PRODUCTION_DECIDE);
    const existing=await tx.salesProductionReview.findUnique({where:{salesOrderId:input.orderId},include:{salesOrder:{select:{status:true,customer:{select:{isActive:true}},lines:{select:{quantity:true,item:{select:{isActive:true,itemType:true,baseUnit:true}}}}}}}});
    if(!existing)return fail('سفارش یافت نشد.',404);
    const next=decide(desk,existing,input,actor,today());
    if(input.action==='SALES_APPROVE')return fail('تأیید نهایی فقط از فاکتور نهایی دارای تأیید مالی معتبر امکان‌پذیر است.');
    const expectedStatus=desk==='sales'?'DRAFT':'CONFIRMED';
    if(existing.salesOrder.status!==expectedStatus)return fail('وضعیت سفارش تغییر کرده است.');
    if(input.action==='PROPOSE'){
      if(!existing.salesOrder.customer.isActive||existing.salesOrder.lines.length===0||existing.salesOrder.lines.some(l=>!l.item.isActive||l.item.itemType!=='FINISHED_GOOD'))return fail('مشتری یا محصول معتبر نیست.');
      for(const l of existing.salesOrder.lines)validateQuantity(l.quantity.toString(),l.item.baseUnit);
    }
    const now=new Date();
    const result=await tx.salesProductionReview.updateMany({where:{salesOrderId:input.orderId,stage:existing.stage,revision:input.revision},data:{stage:next,revision:{increment:1},...(desk==='sales'?{salesActorId:actor,salesAt:now,salesNote:input.note}:{productionActorId:actor,productionAt:now,productionNote:input.note,proposedStart:input.start?new Date(input.start+'T00:00:00.000Z'):null,proposedDelivery:input.delivery?new Date(input.delivery+'T00:00:00.000Z'):null})}});
    if(result.count!==1)return fail('سفارش هم‌زمان تغییر کرده است.');
    if(desk==='sales'){
      const changed=await tx.salesOrder.updateMany({where:{id:input.orderId,status:'DRAFT'},data:{status:next==='SALES_REJECTED'?'CANCELLED':'CONFIRMED'}});
      if(changed.count!==1)return fail('وضعیت سفارش هم‌زمان تغییر کرده است.');
    }
    await tx.auditLog.create({data:{actorUserId:actor,action:input.action,entityType:'SalesOrder',entityId:input.orderId,details:{before:existing.stage,after:next,revision:input.revision+1,note:input.note,start:input.start,delivery:input.delivery}}});
    return {id:input.orderId,stage:next};
  },{isolationLevel:'Serializable',timeout:15000});}catch(e){const code=e&&typeof e==='object'&&'code' in e?e.code:null;if(code==='P2002'||code==='P2034')return fail('مرجع تکراری یا تغییر هم‌زمان؛ فهرست را تازه کنید.');throw e;}
}
export async function readCatalog(actor:string,kind:'customer'|'product',q:string){
  return prisma.$transaction(async tx=>{
    await base(tx,actor,'sales');await requireGrant(tx,actor,'sales.sales_order.create');
    if(kind==='customer')return (await tx.customer.findMany({where:{isActive:true,OR:[{code:{contains:q,mode:'insensitive'}},{name:{contains:q,mode:'insensitive'}}]},select:{code:true,name:true},orderBy:{code:'asc'},take:12})).map(x=>({code:x.code,name:x.name}));
    return (await tx.item.findMany({where:{isActive:true,itemType:'FINISHED_GOOD',OR:[{sku:{contains:q,mode:'insensitive'}},{name:{contains:q,mode:'insensitive'}}]},select:{sku:true,name:true,baseUnit:true},orderBy:{sku:'asc'},take:12})).map(x=>({code:x.sku,name:x.name,unit:x.baseUnit}));
  },{isolationLevel:'RepeatableRead',timeout:15000});
}

export async function loadRecentTimelineEventEntries(tx:Prisma.TransactionClient,actor:string,desk:Desk){
    await base(tx,actor,desk);
    const now=new Date();
    // Only versions linked to released commercial orders are visible, including historical revocations.
    const where:Prisma.ProductionApsBaselineWhereInput={workOrder:{salesOrderLine:{is:{salesOrder:{productionReview:{is:{stage:'SCHEDULE_PROPOSED',release:{isNot:null}}}}}}}};
    const select={id:true,firstAt:true,finishAt:true,approvedAt:true,revokedAt:true,evidence:true,workOrder:{select:{id:true,orderNumber:true,plannedQuantity:true,salesOrderLine:{select:{salesOrderId:true,item:{select:{name:true,sku:true}},salesOrder:{select:{id:true,orderNumber:true}}}}}}} satisfies Prisma.ProductionApsBaselineSelect;
    const [approvals,revocations]=await Promise.all([
      tx.productionApsBaseline.findMany({where:{...where,approvedAt:{lte:now}},orderBy:[{approvedAt:'desc'},{id:'desc'}],take:TIMELINE_EVENT_LIMIT+1,select}),
      tx.productionApsBaseline.findMany({where:{...where,revokedAt:{not:null,lte:now}},orderBy:[{revokedAt:'desc'},{id:'desc'}],take:TIMELINE_EVENT_LIMIT+1,select}),
    ]);
    const normalize=(rows:typeof approvals)=>rows.map(r=>({...r,workOrder:{...r.workOrder,plannedQuantity:r.workOrder.plannedQuantity.toString()}}));
    return recentTimelineEventEntries(normalize(approvals),normalize(revocations),now);
}
export async function readRecentTimelineEvents(actor:string,desk:Desk){
  return prisma.$transaction(async tx=>{
    const data=await loadRecentTimelineEventEntries(tx,actor,desk);
    return {...data,events:data.events.map(x=>x.event)};
  },{isolationLevel:'RepeatableRead',timeout:15000});
}
