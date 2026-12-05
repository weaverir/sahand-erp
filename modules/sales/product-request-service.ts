import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { resolveBomReadiness, resolveRoutingReadiness } from "./product-catalog-policy";
import { REQUEST_GRANTS, REQUEST_PAGE_SIZE, ProductRequestError, parseProductRequest, parseRequestReview, checkRequestTransition, type RequestDesk, type RequestState } from "./product-request-policy";

const readConfig = { isolationLevel: "RepeatableRead" as const, timeout: 20000 };
const writeConfig = { isolationLevel: "Serializable" as const, timeout: 30000 };
async function allowed(tx: Prisma.TransactionClient, actor: string, permission: string) {
  const grant = await checkPermission({ userId: actor, permission }, tx);
  return grant.allowed && grant.scopes.includes("ALL");
}
async function requireRead(tx: Prisma.TransactionClient, actor: string, desk: RequestDesk) {
  const keys = REQUEST_GRANTS[desk];
  if (!await allowed(tx,actor,keys.base) || !await allowed(tx,actor,keys.view) || !await allowed(tx,actor,"items.items.view")) throw new ProductRequestError("مجوز سراسری مشاهده درخواست‌ها و کالا لازم است.",403);
}
async function canWrite(tx: Prisma.TransactionClient, actor: string, desk: RequestDesk) {
  return await allowed(tx,actor,REQUEST_GRANTS[desk].write);
}
function rethrow(error: unknown): never {
  if (typeof error === "object" && error !== null && "code" in error && ["P2002","P2003","P2034"].includes(String(error.code))) throw new ProductRequestError("درخواست هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.",409);
  throw error;
}
export async function readProductRequests(actor: string, desk: RequestDesk, query: { status: RequestState|"ALL"; page: number }) {
  return prisma.$transaction(async tx => {
    await requireRead(tx,actor,desk);
    const writable = await canWrite(tx,actor,desk);
    const where: Prisma.ProductDefinitionRequestWhereInput = query.status === "ALL" ? {} : {status:query.status};
    const total = await tx.productDefinitionRequest.count({where});
    const pages = Math.max(1,Math.ceil(total/REQUEST_PAGE_SIZE));
    const page = Math.min(query.page,pages);
    const rows = await tx.productDefinitionRequest.findMany({where,orderBy:[{updatedAt:"desc"},{id:"desc"}],skip:(page-1)*REQUEST_PAGE_SIZE,take:REQUEST_PAGE_SIZE,select:{id:true,title:true,specification:true,targetSku:true,status:true,version:true,createdById:true,createdAt:true,updatedAt:true,reviewNote:true,reviewedAt:true,createdBy:{select:{fullName:true}},reviewedBy:{select:{fullName:true}},resolvedItem:{select:{sku:true,name:true,isActive:true}}}});
    return {total,pages,page,writable,rows:rows.map(({createdById,...row})=>({...row,canReview:desk==="production"&&writable&&createdById!==actor&&(row.status==="SUBMITTED"||row.status==="IN_REVIEW")}))};
  },readConfig);
}
export async function createProductRequest(actor: string, raw: unknown) {
  const command = parseProductRequest(raw);
  try { return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor,"sales");
    if (!await canWrite(tx,actor,"sales")) throw new ProductRequestError("مجوز ثبت درخواست و مشاهده کالا لازم است.",403);
    const previous=await tx.productDefinitionRequest.findUnique({where:{id:command.id},select:{id:true,createdById:true,title:true,specification:true,targetSku:true}});
    if (previous) {
      if (previous.createdById===actor && previous.title===command.title && previous.specification===command.specification && previous.targetSku===command.targetSku) return {id:previous.id};
      throw new ProductRequestError("شناسه درخواست قبلاً استفاده شده است.",409);
    }
    const target=command.targetSku?await tx.item.findFirst({where:{sku:command.targetSku,isActive:true,itemType:"FINISHED_GOOD"},select:{id:true}}):null;
    if (command.targetSku&&!target) throw new ProductRequestError("کد کالای نهایی فعال پیدا نشد.",404);
    const row=await tx.productDefinitionRequest.create({data:{id:command.id,title:command.title,specification:command.specification,targetSku:command.targetSku,targetItemId:target?.id??null,createdById:actor},select:{id:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCT_DEFINITION_REQUEST_CREATE",entityType:"ProductDefinitionRequest",entityId:row.id,details:{targetItemId:target?.id??null}}});
    return row;
  },writeConfig); } catch(error) { return rethrow(error); }
}
export async function reviewProductRequest(actor:string, raw:unknown) {
  const command=parseRequestReview(raw);
  try { return await prisma.$transaction(async tx=>{
    await requireRead(tx,actor,"production");
    if (!await canWrite(tx,actor,"production")) throw new ProductRequestError("مجوز مستقل بررسی فنی و مشاهده کالا لازم است.",403);
    const current=await tx.productDefinitionRequest.findUnique({where:{id:command.id},select:{id:true,createdById:true,status:true,version:true,targetItemId:true}});
    if (!current) throw new ProductRequestError("درخواست پیدا نشد.",404);
    checkRequestTransition(current.status,current.version,command,current.createdById,actor);
    const now=new Date();
    let resolvedItemId:string|null=null;
    let bomId:string|null=null;
    let routingId:string|null=null;
    if (command.action==="COMPLETED") {
      const item=await tx.item.findFirst({where:{sku:command.resolvedSku ?? "",isActive:true,itemType:"FINISHED_GOOD"},select:{id:true,productProfile:{select:{bomVersions:{where:{status:"APPROVED",AND:[{OR:[{effectiveFrom:null},{effectiveFrom:{lte:now}}]},{OR:[{effectiveUntil:null},{effectiveUntil:{gte:now}}]}]},take:2,select:{id:true,lines:{select:{isOptional:true}}}},routingVersions:{where:{status:"APPROVED"},take:2,select:{id:true,_count:{select:{steps:true}}}}}}}});
      if (!item || (current.targetItemId && item.id!==current.targetItemId)) throw new ProductRequestError("کالای نتیجه معتبر نیست یا با کالای درخواست تطابق ندارد.",409);
      const boms=item.productProfile?.bomVersions??[], routes=item.productProfile?.routingVersions??[];
      if (resolveBomReadiness({versionCount:boms.length,lineCount:boms[0]?.lines.length??0,hasOptionalLines:boms[0]?.lines.some(l=>l.isOptional)??false})!=="READY" || resolveRoutingReadiness({versionCount:routes.length,stepCount:routes[0]?._count.steps??0})!=="READY") throw new ProductRequestError("برای تکمیل، دقیقاً یک BOM مؤثر مصوب و یک مسیر ساخت مصوب معتبر لازم است.",409);
      resolvedItemId=item.id; bomId=boms[0].id; routingId=routes[0].id;
    }
    const changed=await tx.productDefinitionRequest.updateMany({where:{id:current.id,version:command.version,status:current.status},data:{status:command.action,resolvedItemId,reviewedById:actor,reviewNote:command.reason,reviewedAt:now,version:{increment:1}}});
    if (changed.count!==1) throw new ProductRequestError("نسخه درخواست تغییر کرده است.",409);
    await tx.auditLog.create({data:{actorUserId:actor,action:"PRODUCT_DEFINITION_REQUEST_REVIEW",entityType:"ProductDefinitionRequest",entityId:current.id,details:{from:current.status,to:command.action,reason:command.reason,resolvedItemId,bomId,routingId,version:command.version+1}}});
    return {id:current.id};
  },writeConfig); } catch(error) { return rethrow(error); }
}
