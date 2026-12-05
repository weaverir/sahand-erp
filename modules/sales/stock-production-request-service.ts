import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { aggregateKitNeeds } from "./production-release-policy";
import { STOCK_REQUEST_GRANTS, STOCK_RELEASE_GRANTS, STOCK_REQUEST_PAGE_SIZE, StockProductionRequestError, parseStockProductionRequest, parseStockRequestReview, assertStockRequestReview, tehranDate, type StockRequestDesk, type StockRequestState } from "./stock-production-request-policy";
const readConfig={isolationLevel:"RepeatableRead" as const,timeout:20000};
const writeConfig={isolationLevel:"Serializable" as const,timeout:30000};
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){
  const grant=await checkPermission({userId:actor,permission},tx);
  return grant.allowed&&grant.scopes.includes("ALL");
}
async function requireRead(tx:Prisma.TransactionClient,actor:string,desk:StockRequestDesk){
  for(const key of [STOCK_REQUEST_GRANTS[desk].base,STOCK_REQUEST_GRANTS[desk].view,"items.items.view"]){
    if(!await allowed(tx,actor,key)) throw new StockProductionRequestError("مجوز سراسری مشاهده درخواست‌ها و کالا لازم است.",403);
  }
}
async function requireWrite(tx:Prisma.TransactionClient,actor:string,desk:StockRequestDesk){
  await requireRead(tx,actor,desk);
  if(!await allowed(tx,actor,STOCK_REQUEST_GRANTS[desk].write)) throw new StockProductionRequestError("مجوز مستقل اقدام لازم است.",403);
}
function rethrow(error:unknown):never{
  if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034"].includes(String(error.code))) throw new StockProductionRequestError("درخواست هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.",409);
  throw error;
}
export async function readStockProductionRequests(actor:string,desk:StockRequestDesk,query:{status:StockRequestState|"ALL";page:number}){
  return prisma.$transaction(async tx=>{
    await requireRead(tx,actor,desk);
    const writable=await allowed(tx,actor,STOCK_REQUEST_GRANTS[desk].write);
    const releaseAllowed=desk==="production"&&(await Promise.all(STOCK_RELEASE_GRANTS.map(key=>allowed(tx,actor,key)))).every(Boolean);
    const where:Prisma.StockProductionRequestWhereInput=query.status==="ALL"?{}:{status:query.status};
    const total=await tx.stockProductionRequest.count({where});
    const pages=Math.max(1,Math.ceil(total/STOCK_REQUEST_PAGE_SIZE)),page=Math.min(query.page,pages);
    const rows=await tx.stockProductionRequest.findMany({where,orderBy:[{updatedAt:"desc"},{id:"desc"}],skip:(page-1)*STOCK_REQUEST_PAGE_SIZE,take:STOCK_REQUEST_PAGE_SIZE,select:{id:true,sku:true,productName:true,quantity:true,requestedDate:true,reason:true,status:true,version:true,createdById:true,createdAt:true,reviewNote:true,reviewedAt:true,createdBy:{select:{fullName:true}},reviewedBy:{select:{fullName:true}},item:{select:{sku:true,isActive:true}},workOrder:{select:{id:true,orderNumber:true,status:true}}}});
    return {total,pages,page,writable,rows:rows.map(({createdById,...row})=>({...row,canReview:desk==="production"&&writable&&createdById!==actor&&row.status==="SUBMITTED",canRelease:releaseAllowed&&createdById!==actor&&row.status==="APPROVED"&&!row.workOrder}))};
  },readConfig);
}
export async function searchStockRequestProducts(actor:string,raw:unknown){
  if(typeof raw!=="string"||raw.length>100||/[\x00-\x1f\x7f]/.test(raw)||raw.trim().length<2)throw new StockProductionRequestError("حداقل دو نویسه معتبر وارد کنید.",400);
  const q=raw.trim();
  return prisma.$transaction(async tx=>{
    await requireWrite(tx,actor,"sales");
    return tx.item.findMany({where:{isActive:true,itemType:"FINISHED_GOOD",baseUnit:"PIECE",OR:[{sku:{contains:q,mode:"insensitive"}},{name:{contains:q,mode:"insensitive"}}]},select:{sku:true,name:true},orderBy:[{name:"asc"},{id:"asc"}],take:20});
  },readConfig);
}
export async function createStockProductionRequest(actor:string,raw:unknown){
  const cmd=parseStockProductionRequest(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireWrite(tx,actor,"sales");
    const prior=await tx.stockProductionRequest.findUnique({where:{id:cmd.id},select:{id:true,createdById:true,sku:true,quantity:true,requestedDate:true,reason:true}});
    if(prior){
      if(prior.createdById===actor&&prior.sku===cmd.sku&&prior.quantity===cmd.quantity&& (prior.requestedDate?.toISOString().slice(0,10)??null)===cmd.requestedDate&&prior.reason===cmd.reason) return {id:prior.id};
      throw new StockProductionRequestError("شناسه درخواست قبلاً استفاده شده است.",409);
    }
    if(cmd.requestedDate&&cmd.requestedDate<tehranDate(new Date())) throw new StockProductionRequestError("تاریخ موردنیاز نباید گذشته باشد.");
    const item=await tx.item.findFirst({where:{sku:cmd.sku,isActive:true,itemType:"FINISHED_GOOD",baseUnit:"PIECE"},select:{id:true,sku:true,name:true}});
    if(!item) throw new StockProductionRequestError("محصول نهایی شمارشی فعال پیدا نشد.",404);
    const row=await tx.stockProductionRequest.create({data:{id:cmd.id,itemId:item.id,sku:item.sku,productName:item.name,quantity:cmd.quantity,requestedDate:cmd.requestedDate?new Date(`${cmd.requestedDate}T00:00:00.000Z`):null,reason:cmd.reason,createdById:actor},select:{id:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"STOCK_PRODUCTION_REQUEST_CREATE",entityType:"StockProductionRequest",entityId:row.id,details:{itemId:item.id,quantity:cmd.quantity,requestedDate:cmd.requestedDate}}});
    return row;
  },writeConfig);}catch(error){return rethrow(error);}
}
export async function reviewStockProductionRequest(actor:string,raw:unknown){
  const cmd=parseStockRequestReview(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireWrite(tx,actor,"production");
    const current=await tx.stockProductionRequest.findUnique({where:{id:cmd.id},select:{id:true,itemId:true,quantity:true,createdById:true,status:true,version:true}});
    if(!current) throw new StockProductionRequestError("درخواست پیدا نشد.",404);
    assertStockRequestReview(current.status,current.version,current.createdById,actor,cmd);
    const now=new Date();
    let evidence: {bomId:string;routingId:string;plannedKitCount:number}|null=null;
    if(cmd.action==="APPROVED"){
      const item=await tx.item.findFirst({where:{id:current.itemId,isActive:true,itemType:"FINISHED_GOOD",baseUnit:"PIECE"},select:{id:true,productProfile:{select:{id:true}}}});
      if(!item?.productProfile) throw new StockProductionRequestError("محصول فعال با پروفایل ساخت لازم است.",409);
      const profileId=item.productProfile.id;
      const boms=await tx.bomVersion.findMany({where:{productProfileId:profileId,status:"APPROVED",AND:[{OR:[{effectiveFrom:null},{effectiveFrom:{lte:now}}]},{OR:[{effectiveUntil:null},{effectiveUntil:{gt:now}}]}]},take:2,select:{id:true,lines:{orderBy:{sequence:"asc"},take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}});
      const routes=await tx.routingVersion.findMany({where:{productProfileId:profileId,status:"APPROVED"},take:2,select:{id:true,createdByUserId:true,approvedByUserId:true,approvedAt:true,steps:{orderBy:{sequence:"asc"},take:31,select:{sequence:true,workCenterCode:true,inputUnit:true,outputUnit:true,incomingMultiplier:true,requiresQC:true,independentQcRequired:true,operatorReview:true,qualityPlan:{select:{required:true}}}}}});
      if(boms.length!==1||routes.length!==1) throw new StockProductionRequestError("دقیقاً یک BOM مؤثر و یک مسیر ساخت مصوب لازم است.",409);
      const b=boms[0],route=routes[0];
      if(!b.lines.length||b.lines.length>100||b.lines.some(l=>l.isOptional||!l.componentItem.isActive||l.componentItemId===item.id)) throw new StockProductionRequestError("مواد BOM کامل و فعال نیستند.",409);
      if(!route.createdByUserId||!route.approvedByUserId||route.createdByUserId===route.approvedByUserId||!route.approvedAt||route.approvedAt>now||!route.steps.length||route.steps.length>30||route.steps.at(-1)?.outputUnit!=="PIECE"||route.steps.some((s,i)=>s.sequence!==i+1||!s.inputUnit||!s.outputUnit||!s.workCenterCode||(s.independentQcRequired&&!s.qualityPlan?.required)||(s.operatorReview&&(s.requiresQC||i===route.steps.length-1))||(i===0?s.incomingMultiplier!==null:(route.steps[i-1].outputUnit===s.inputUnit)!==(s.incomingMultiplier===null)))) throw new StockProductionRequestError("مسیر ساخت مصوب با واحدها و کنترل کیفیت معتبر لازم است.",409);
      const materials=b.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()}));
      // Pure demand calculation only. No work order, reservation, QR or stock movement.
      try{
        const plan=aggregateKitNeeds([{workOrderId:current.id,orderNumber:current.id,status:"RELEASED",plannedQuantity:String(current.quantity),bomStatus:"APPROVED",materials}]);
        evidence={bomId:b.id,routingId:route.id,plannedKitCount:plan.count};
      }catch(error){throw new StockProductionRequestError(error instanceof Error?error.message:"برنامه مواد نامعتبر است.",409);}
    }
    const changed=await tx.stockProductionRequest.updateMany({where:{id:current.id,status:"SUBMITTED",version:cmd.version},data:{status:cmd.action,reviewedById:actor,reviewNote:cmd.reason,reviewedAt:now,version:{increment:1}}});
    if(changed.count!==1) throw new StockProductionRequestError("نسخه درخواست تغییر کرده است.",409);
    await tx.auditLog.create({data:{actorUserId:actor,action:"STOCK_PRODUCTION_REQUEST_REVIEW",entityType:"StockProductionRequest",entityId:current.id,details:{from:current.status,to:cmd.action,reason:cmd.reason,version:cmd.version+1,evidence}}});
    return {id:current.id};
  },writeConfig);}catch(error){return rethrow(error);}
}
