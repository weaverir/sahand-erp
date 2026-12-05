import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { MaterialKitError, prepareKitInTransaction } from "@/modules/warehouse/material-kit-service";
import { DeskError } from "./order-policy";
import { aggregateKitNeeds, RELEASE_LIMITS } from "./production-release-policy";
import { reconcileStockReleaseSupply } from "./stock-production-supply-policy";
import { parseStockRelease, parseStockReleaseId, STOCK_RELEASE_GRANTS, StockProductionRequestError } from "./stock-production-request-policy";
function fail(message:string,status=409):never {throw new StockProductionRequestError(message,status);}
async function requireRelease(tx:Prisma.TransactionClient,actor:string){
  for(const permission of STOCK_RELEASE_GRANTS){const g=await checkPermission({userId:actor,permission},tx);if(!g.allowed||!g.scopes.includes("ALL"))fail("مجوزهای مستقل آزادسازی تولید مازاد لازم است.",403);}
}
function record(value:unknown):Record<string,unknown>|null{return value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;}
async function loadPlan(tx:Prisma.TransactionClient,actor:string,id:string,now:Date,start:Date=now){
  const r=await tx.stockProductionRequest.findUnique({where:{id},select:{id:true,status:true,version:true,quantity:true,itemId:true,sku:true,productName:true,createdById:true,reviewedById:true,reviewedAt:true,requestedDate:true,workOrder:{select:{id:true}}}});
  if(!r)return fail("درخواست پیدا نشد.",404);
  if(r.createdById===actor)return fail("آزادسازی باید مستقل از ثبت درخواست فروش باشد.",403);
  if(r.status!=="APPROVED"||r.workOrder||!r.reviewedById||r.reviewedById===r.createdById||!r.reviewedAt||r.reviewedAt>now)return fail("درخواست مصوب و آزادسازی‌نشده لازم است.");
  const approvals=await tx.auditLog.findMany({where:{entityType:"StockProductionRequest",entityId:id,action:"STOCK_PRODUCTION_REQUEST_REVIEW"},orderBy:{createdAt:"desc"},take:2,select:{actorUserId:true,details:true}});
  const a=approvals.length===1?approvals[0]:null,d=record(a?.details),e=record(d?.evidence);
  if(a?.actorUserId!==r.reviewedById||d?.from!=="SUBMITTED"||d.to!=="APPROVED"||d.version!==r.version||!e)return fail("شواهد تأیید تقاضا معتبر نیست.");
  const item=await tx.item.findFirst({where:{id:r.itemId,isActive:true,itemType:"FINISHED_GOOD",baseUnit:"PIECE"},select:{id:true,sku:true,name:true,productProfile:{select:{id:true}}}});
  if(!item?.productProfile||item.sku!==r.sku||item.name!==r.productName)return fail("کالا یا پروفایل ساخت تغییر کرده است؛ بررسی مجدد لازم است.");
  const profileId=item.productProfile.id;
  const boms=await tx.bomVersion.findMany({where:{productProfileId:profileId,status:"APPROVED",AND:[{OR:[{effectiveFrom:null},{effectiveFrom:{lte:now}}]},{OR:[{effectiveUntil:null},{effectiveUntil:{gt:start>now?start:now}}]}]},take:2,select:{id:true,versionNumber:true,lines:{orderBy:{sequence:"asc"},take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}});
  const routes=await tx.routingVersion.findMany({where:{productProfileId:profileId,status:"APPROVED"},take:2,select:{id:true,versionNumber:true,createdByUserId:true,approvedByUserId:true,approvedAt:true,steps:{orderBy:{sequence:"asc"},take:31,select:{id:true,sequence:true,operationCode:true,operationName:true,workCenterCode:true,inputUnit:true,outputUnit:true,incomingMultiplier:true,requiresQC:true,independentQcRequired:true,operatorReview:true,qualityPlan:{select:{required:true}}}}}});
  if(boms.length!==1||routes.length!==1)return fail("دقیقاً یک BOM مؤثر و یک مسیر ساخت مصوب لازم است.");
  const b=boms[0],route=routes[0];
  if(b.id!==e.bomId||route.id!==e.routingId)return fail("نسخه استاندارد فنی نسبت به تأیید تقاضا تغییر کرده است.");
  if(!b.lines.length||b.lines.length>100||b.lines.some(l=>l.isOptional||!l.componentItem.isActive||l.componentItemId===item.id))return fail("مواد BOM کامل و فعال نیستند.");
  if(!route.createdByUserId||!route.approvedByUserId||route.createdByUserId===route.approvedByUserId||!route.approvedAt||route.approvedAt>now||!route.steps.length||route.steps.length>30||route.steps.at(-1)?.outputUnit!=="PIECE"||route.steps.some((s,i)=>s.sequence!==i+1||!s.inputUnit||!s.outputUnit||!s.workCenterCode||(s.independentQcRequired&&!s.qualityPlan?.required)||(s.operatorReview&&(s.requiresQC||i===route.steps.length-1))||(i===0?s.incomingMultiplier!==null:(route.steps[i-1].outputUnit===s.inputUnit)!==(s.incomingMultiplier===null))))return fail("مسیر ساخت مصوب با واحدها و کنترل کیفیت معتبر لازم است.");
  const materials=b.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()}));
  const orderNumber=`WO-STOCK-${r.id}`;
  let demand:ReturnType<typeof aggregateKitNeeds>;
  try{demand=aggregateKitNeeds([{workOrderId:r.id,orderNumber,status:"RELEASED",plannedQuantity:String(r.quantity),bomStatus:"APPROVED",materials}]);}
  catch(error){if(error instanceof DeskError)return fail(error.message,error.statusCode);return fail("برنامه مواد یا کیت نامعتبر است؛ بررسی فنی لازم است.");}
  if(demand.count!==e.plannedKitCount)return fail("برنامه کیت نسبت به تأیید تقاضا تغییر کرده است.");
  return {r,item,profileId,b,route,materials,orderNumber,demand};
}
export async function readStockProductionRelease(actor:string,rawId:unknown){
  const id=parseStockReleaseId(rawId);
  return prisma.$transaction(async tx=>{
    await requireRelease(tx,actor);
    const p=await loadPlan(tx,actor,id,new Date());
    const [locations,users]=await Promise.all([
      tx.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouseId:"asc"},{code:"asc"}],take:RELEASE_LIMITS.locations+1}),
      tx.user.findMany({where:{isActive:true,accessLevel:"ERP",employeeAssignments:{some:{status:"ACTIVE"}}},select:{id:true,fullName:true,username:true},orderBy:[{fullName:"asc"},{id:"asc"}],take:RELEASE_LIMITS.receivers+1})
    ]);
    if(locations.length>RELEASE_LIMITS.locations||users.length>RELEASE_LIMITS.receivers)return fail("تعداد محل‌ها یا تحویل‌گیرندگان از سقف بررسی بیشتر است.");
    const receivers=(await Promise.all(users.map(async user=>({user,allowed:(await checkPermission({userId:user.id,permission:"production.work_order.view"},tx)).allowed})))).filter(x=>x.allowed).map(x=>x.user);
    return {id,version:p.r.version,sku:p.item.sku,name:p.item.name,quantity:p.r.quantity,requestedDate:p.r.requestedDate?.toISOString().slice(0,10)??null,kitCount:p.demand.count,needs:p.demand.needs,locations,receivers};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
export async function releaseStockProduction(actor:string,raw:unknown){
  const cmd=parseStockRelease(raw);
  try{return await prisma.$transaction(async tx=>{
    await requireRelease(tx,actor);
    const now=new Date(),start=new Date(`${cmd.start}T00:00:00+03:30`),end=new Date(`${cmd.end}T23:59:59.999+03:30`);
    // Reparse after acquiring the transaction, including the Tehran day boundary.
    parseStockRelease(raw,now);
    const p=await loadPlan(tx,actor,cmd.id,now,start);
    if(p.r.version!==cmd.version)return fail("نسخه درخواست تغییر کرده است.");
    const loc=await tx.stockLocation.findFirst({where:{id:cmd.locationId,isActive:true,warehouse:{isActive:true}},select:{id:true}});
    if(!loc)return fail("محل انبار فعال نیست.");
    const receiver=await tx.user.findFirst({where:{id:cmd.receiverId,isActive:true,accessLevel:"ERP",employeeAssignments:{some:{status:"ACTIVE"}}},select:{id:true}});
    if(!receiver||!(await checkPermission({userId:receiver.id,permission:"production.work_order.view"},tx)).allowed)return fail("تحویل‌گیرنده فعال و دارای مجوز تولید لازم است.");
    const updated=await tx.stockProductionRequest.updateMany({where:{id:cmd.id,status:"APPROVED",version:cmd.version},data:{version:{increment:1}}});
    if(updated.count!==1)return fail("درخواست هم‌زمان تغییر کرده است.");
    const order=await tx.workOrder.create({data:{orderNumber:p.orderNumber,stockProductionRequestId:p.r.id,productProfileId:p.profileId,bomVersionId:p.b.id,routingVersionId:p.route.id,plannedQuantity:String(p.r.quantity),status:"RELEASED",plannedStartAt:start,plannedEndAt:end,productSnapshot:{itemId:p.item.id,sku:p.item.sku,name:p.item.name,quantity:String(p.r.quantity),unit:"PIECE"},bomSnapshot:{id:p.b.id,version:p.b.versionNumber,materials:p.materials},routingSnapshot:{id:p.route.id,version:p.route.versionNumber,steps:p.route.steps.map(s=>({...s,incomingMultiplier:s.incomingMultiplier?.toString()??null}))},notes:cmd.note},select:{id:true,orderNumber:true}});
    const kits:{id:string;status:string}[]=[];
    for(const kit of p.demand.plans[0].kits){
      const input={workOrderId:order.id,sequence:kit.sequence,sourceLocationId:loc.id,receiverUserId:receiver.id};
      const prepared=cmd.mode==="RESERVE_AVAILABLE"?await prepareKitInTransaction(tx,input,actor,{allowIncomplete:true}):await prepareKitInTransaction(tx,input,actor);
      if(prepared.status!=="PREPARED"&&(cmd.mode!=="RESERVE_AVAILABLE"||prepared.status!=="WAITING_MATERIALS"))return fail("وضعیت رزرو کیت معتبر نیست.");
      kits.push(prepared);
    }
    // Derive the shortage from actual committed-to-this-transaction holds, not nominal stock.
    const lines=await tx.materialIssueKitLine.findMany({where:{kitId:{in:kits.map(k=>k.id)}},take:2001,select:{kitId:true,itemId:true,batchId:true,quantity:true,reservation:{select:{id:true,itemId:true,batchId:true,locationId:true,referenceType:true,referenceId:true,isActive:true,quantity:true}}}});
    const supply=reconcileStockReleaseSupply(p.demand.needs,kits,lines,loc.id,cmd.start);
    for(const request of supply.requests)await tx.productionSupplyRequest.create({data:{...request,stockWorkOrderId:order.id,locationId:loc.id}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"STOCK_PRODUCTION_RELEASED",entityType:"StockProductionRequest",entityId:p.r.id,details:{workOrderId:order.id,orderNumber:order.orderNumber,sourceLocationId:loc.id,receiverUserId:receiver.id,kitCount:p.demand.count,preparedKitCount:kits.filter(k=>k.status==="PREPARED").length,needs:supply.needs,orders:[{workOrderId:order.id,orderNumber:order.orderNumber,quantity:String(p.r.quantity),bomVersionId:p.b.id,routingVersionId:p.route.id}],start:cmd.start,end:cmd.end,note:cmd.note,reservationMode:cmd.mode,supplyRequestCount:supply.requests.length}}});
    return {workOrderId:order.id,orderNumber:order.orderNumber,kitCount:p.demand.count};
  },{isolationLevel:"Serializable",timeout:45000});}catch(error){
    if(error instanceof MaterialKitError)return fail(error.message,error.statusCode);
    if(typeof error==="object"&&error!==null&&"code" in error&&["P2002","P2003","P2034","P2028"].includes(String(error.code)))return fail("تداخل هم‌زمان یا پایان مهلت؛ هیچ آزادسازی ناقصی ثبت نشد.");
    throw error;
  }
}
