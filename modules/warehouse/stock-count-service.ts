import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { COUNT_BASE, COUNT_CREATE, COUNT_APPROVE, CountError, parseCountCommand, parseCountQuery, countTransition, countAmount, countText, normalizeCountRows, assertCountSnapshot } from "./stock-count-policy";
function fail(message:string,statusCode=409):never{throw new CountError(message,statusCode);}
async function allowed(tx:Prisma.TransactionClient,actor:string,permission:string){const g=await checkPermission({userId:actor,permission},tx);return g.allowed&&g.scopes.includes("ALL");}
async function grant(tx:Prisma.TransactionClient,actor:string,permission:string){if(!await allowed(tx,actor,permission))fail("مجوز سراسری لازم است.",403);}
async function base(tx:Prisma.TransactionClient,actor:string){for(const key of COUNT_BASE)await grant(tx,actor,key);}
async function serial<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){for(let i=0;i<3;i++){try{return await prisma.$transaction(fn,{isolationLevel:"Serializable",timeout:15000});}catch(e){const code=e&&typeof e==="object"&&"code" in e?e.code:null;if(code==="P2034"&&i<2)continue;if(code==="P2034"||code==="P2002")fail("شمارش باز یا ثبت هم‌زمان؛ فهرست را بررسی کنید.");throw e;}}return fail("ثبت ناموفق بود.");}
async function snapshot(tx:Prisma.TransactionClient,batchId:string,locationId:string){
  const [batch,location,balances,movements]=await Promise.all([
    tx.batch.findUnique({where:{id:batchId},select:{id:true,itemId:true,batchNumber:true,qualityStatus:true,updatedAt:true,item:{select:{sku:true,name:true,baseUnit:true,isActive:true,updatedAt:true}}}}),
    tx.stockLocation.findUnique({where:{id:locationId},select:{id:true,name:true,isActive:true,updatedAt:true,warehouse:{select:{name:true,isActive:true,updatedAt:true}}}}),
    tx.stockBalance.findMany({where:{batchId,locationId},take:4,select:{id:true,itemId:true,status:true,quantity:true,updatedAt:true}}),
    tx.stockMovement.aggregate({where:{batchId,status:"POSTED",OR:[{sourceLocationId:locationId},{destinationLocationId:locationId}]},_count:{_all:true},_max:{updatedAt:true}}),
  ]);
  if(!batch||!location||!location.isActive||!location.warehouse.isActive||!batch.item.isActive||balances.some(r=>r.itemId!==batch.itemId))fail("بچ، کالا یا محل معتبر و فعال نیست.");
  const book=normalizeCountRows(balances.map(r=>({id:r.id,status:r.status,quantity:r.quantity.toString(),updatedAt:r.updatedAt.toISOString()})),batch.item.baseUnit);
  const fingerprint=JSON.stringify({batchId,locationId,itemId:batch.itemId,unit:batch.item.baseUnit,batchUpdatedAt:batch.updatedAt.toISOString(),itemUpdatedAt:batch.item.updatedAt.toISOString(),quality:batch.qualityStatus,locationUpdatedAt:location.updatedAt.toISOString(),warehouseUpdatedAt:location.warehouse.updatedAt.toISOString(),rows:book.rows,movementCount:movements._count._all,movementUpdatedAt:movements._max.updatedAt?.toISOString()??null});
  return {itemId:batch.itemId,sku:batch.item.sku,itemName:batch.item.name,batchNumber:batch.batchNumber,locationName:`${location.warehouse.name} / ${location.name}`,unit:batch.item.baseUnit,bookQuantity:book.bookQuantity,fingerprint};
}
const select={id:true,itemId:true,batchId:true,locationId:true,sku:true,itemName:true,batchNumber:true,locationName:true,unit:true,bookQuantity:true,countedQuantity:true,fingerprint:true,status:true,revision:true,startNote:true,countNote:true,decisionNote:true,createdByUserId:true,decidedByUserId:true,createdAt:true,submittedAt:true,decidedAt:true,creator:{select:{fullName:true}},decider:{select:{fullName:true}}} as const;
export async function actStockCount(actor:string,raw:unknown){const cmd=parseCountCommand(raw);return serial(async tx=>{
  await base(tx,actor);await grant(tx,actor,cmd.action==="APPROVE"||cmd.action==="REJECT"?COUNT_APPROVE:COUNT_CREATE);
  if(cmd.action==="START"){
    const balance=await tx.stockBalance.findUnique({where:{id:cmd.balanceId},select:{batchId:true,locationId:true,itemId:true}});if(!balance?.batchId)fail("مانده بچ‌دار پیدا نشد.",404);
    const data=await snapshot(tx,balance.batchId,balance.locationId);if(data.itemId!==balance.itemId)fail("هویت کالا نامعتبر است.");
    const existing=await tx.warehouseStockCount.findFirst({where:{batchId:balance.batchId,locationId:balance.locationId,status:{in:["OPEN","SUBMITTED"]}},select:{id:true}});if(existing)fail("برای این بچ و محل شمارش باز وجود دارد.");
    const row=await tx.warehouseStockCount.create({data:{...data,batchId:balance.batchId,locationId:balance.locationId,createdByUserId:actor,startNote:cmd.note},select:{id:true,status:true,revision:true}});
    await tx.auditLog.create({data:{actorUserId:actor,action:"STOCK_COUNT_START",entityType:"WarehouseStockCount",entityId:row.id,details:{batchId:balance.batchId,locationId:balance.locationId,bookQuantity:data.bookQuantity,unit:data.unit,note:cmd.note}}});return row;
  }
  const row=await tx.warehouseStockCount.findUnique({where:{id:cmd.countId},select});if(!row)fail("سند شمارش پیدا نشد.",404);
  const status=countTransition(row,cmd,actor);let counted:string|null=null;
  if(cmd.action==="SUBMIT"||cmd.action==="APPROVE"){
    const current=await snapshot(tx,row.batchId,row.locationId);assertCountSnapshot(row.fingerprint,current.fingerprint);
    if(cmd.action==="SUBMIT")counted=countText(countAmount(cmd.quantity,row.unit));else if(row.countedQuantity===null||row.submittedAt===null)fail("شواهد شمارش ناقص است.");
  }
  const now=new Date();const revision=row.revision+1;
  const data=cmd.action==="SUBMIT"?{status,revision,countedQuantity:counted,countNote:cmd.note,submittedAt:now}:{status,revision,decidedByUserId:actor,decidedAt:now,decisionNote:cmd.note};
  const changed=await tx.warehouseStockCount.updateMany({where:{id:row.id,status:row.status,revision:row.revision},data});if(changed.count!==1)fail("نسخه شمارش تغییر کرده است.");
  await tx.auditLog.create({data:{actorUserId:actor,action:`STOCK_COUNT_${cmd.action}`,entityType:"WarehouseStockCount",entityId:row.id,details:{before:row.status,after:status,revision,note:cmd.note,...(counted===null?{}:{countedQuantity:counted})}}});return {id:row.id,status,revision};
});}
export async function readStockCounts(actor:string,q:ReturnType<typeof parseCountQuery>){return prisma.$transaction(async tx=>{
  await base(tx,actor);const [create,approve]=await Promise.all([allowed(tx,actor,COUNT_CREATE),allowed(tx,actor,COUNT_APPROVE)]);
  const candidates=q.sku&&create?await tx.stockBalance.findMany({where:{item:{sku:q.sku,isActive:true},batchId:{not:null},location:{isActive:true,warehouse:{isActive:true}}},take:301,orderBy:{id:"asc"},select:{id:true,batchId:true,locationId:true,item:{select:{sku:true,name:true,baseUnit:true}},batch:{select:{batchNumber:true}},location:{select:{name:true,warehouse:{select:{name:true}}}}}}):[];
  if(candidates.length>300)fail("تعداد مانده‌های این کالا بیش از حد گزارش است.",422);
  const unique=new Map<string,typeof candidates[number]>();for(const r of candidates){if(r.batchId)unique.set(JSON.stringify([r.batchId,r.locationId]),r);}
  const rows=await tx.warehouseStockCount.findMany({orderBy:[{createdAt:"desc"},{id:"asc"}],skip:(q.page-1)*30,take:31,select});const selected=q.countId?await tx.warehouseStockCount.findUnique({where:{id:q.countId},select}):null;if(q.countId&&!selected)fail("سند پیدا نشد.",404);
  const serialize=(r:typeof rows[number])=>({id:r.id,sku:r.sku,itemName:r.itemName,batchNumber:r.batchNumber,locationName:r.locationName,unit:r.unit,status:r.status,revision:r.revision,createdByUserId:r.createdByUserId,creator:r.creator.fullName,decider:r.decider?.fullName??null,startNote:r.startNote,countNote:r.countNote,decisionNote:r.decisionNote,createdAt:r.createdAt.toISOString(),submittedAt:r.submittedAt?.toISOString()??null,decidedAt:r.decidedAt?.toISOString()??null,bookQuantity:r.status==="OPEN"?null:r.bookQuantity.toString(),countedQuantity:r.countedQuantity?.toString()??null,variance:r.countedQuantity===null?null:countText(countAmount(r.countedQuantity.toString(),r.unit)-countAmount(r.bookQuantity.toString(),r.unit))});
  return {actor,grants:{create,approve},candidates:[...unique.values()],rows:rows.slice(0,30).map(serialize),hasNext:rows.length>30,selected:selected?serialize(selected):null};
},{isolationLevel:"RepeatableRead",timeout:15000});}
