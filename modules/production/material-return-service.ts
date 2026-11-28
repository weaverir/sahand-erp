import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { identifier, parseQuantity, type Unit } from "./execution-policy";
import {
  RETURN_QR_PATTERN, RETURN_REFERENCE_TYPE, assertExactReturn, parseReturnRequest, parseReturnDecision,
  verifiedReturnable,
} from "./material-return-policy";

export class ProductionMaterialReturnError extends Error {
  constructor(message: string, public readonly statusCode = 409) { super(message); this.name = "ProductionMaterialReturnError"; }
}
const TX = { isolationLevel: "Serializable" as const, timeout: 20000 };
function fail(message: string, statusCode = 409): never { throw new ProductionMaterialReturnError(message, statusCode); }
const isCode = (error: unknown, code: string): boolean => !!error && typeof error === "object" && "code" in error && error.code === code;
async function transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let retry = 0; retry < 3; retry++) {
    try { return await prisma.$transaction(fn, TX); }
    catch (error) {
      if (isCode(error, "P2034") && retry < 2) continue;
      if (isCode(error, "P2034")) fail("تداخل در ثبت هم‌زمان؛ وضعیت را تازه‌سازی کنید.");
      if (isCode(error, "P2002")) fail("برگشت فعال یا ثبت‌شده دیگری برای این کیت وجود دارد.");
      throw error;
    }
  }
  return fail("ثبت ناموفق بود.");
}

const kitSelect = {
  id: true, status: true, receiverUserId: true, sequence: true, sourceLocationId: true,
  workOrder: { select: { orderNumber: true, status: true, routingVersion: { select: { steps: { orderBy: {sequence:"asc" as const}, select: {id:true,sequence:true} } } } } },
  lines: { orderBy: {lineNumber:"asc" as const}, select: {
    id: true, itemId: true, batchId: true, quantity: true,
    item: {select: { sku:true,name:true,baseUnit:true }}, batch: {select: { batchNumber:true }},
  } },
  stationHandoffs: { orderBy: {sequence:"asc" as const}, select: {
    id:true,sequence:true,routingStepId:true,status:true,assignment: {select: {session: {select:{supervisorUserId:true}}}},
    materialReports: { where: {status:"VERIFIED" as const}, select: { status:true, lines: {select: {kitLineId:true,consumedQuantity:true,scrapQuantity:true,observedRemaining:true}} } },
  } },
} as const;

type ReturnSourceKit = NonNullable<Awaited<ReturnType<typeof loadKit>>>;
async function loadKit(tx: Prisma.TransactionClient, id: string) {
  return tx.materialIssueKit.findUnique({where:{id},select:kitSelect});
}
function remainingForKit(kit: ReturnSourceKit) {
  try { return verifiedReturnable({
    kitStatus: kit.status,
    kitLines: kit.lines.map(l => ({id:l.id,itemId:l.itemId,batchId:l.batchId,quantity:l.quantity.toString(),unit:l.item.baseUnit as Unit})),
    route: kit.workOrder.routingVersion.steps,
    stages: kit.stationHandoffs.map(s=>({
      sequence:s.sequence,routingStepId:s.routingStepId,handoffStatus:s.status,
      reports:s.materialReports.map(r=>({status:r.status,lines:r.lines.map(l=>({
        kitLineId:l.kitLineId,consumedQuantity:l.consumedQuantity.toString(),scrapQuantity:l.scrapQuantity.toString(),observedRemaining:l.observedRemaining.toString()
      }))})),
    })),
  }); } catch(error) { return fail(error instanceof Error ? error.message : "مانده مواد نامعتبر است."); }
}
const returnSelect = {
  id:true,qrCode:true,kitId:true,revision:true,status:true,destinationLocationId:true,requestedByUserId:true,receivedByUserId:true,
  requestNote:true,reviewNote:true,requestedAt:true,receivedAt:true,
  kit: {select:{sequence:true,receiverUserId:true,workOrder:{select:{orderNumber:true}},sourceLocation:{select:{name:true}}}},
  destinationLocation: {select:{name:true,warehouse:{select:{name:true}}}},
  lines: {select:{id:true,kitLineId:true,quantity:true,receivedBatchId:true,
    kitLine:{select:{item:{select:{name:true,sku:true,baseUnit:true}},batch:{select:{batchNumber:true}}}},
  }},
} as const;
type ReturnView = Prisma.ProductionMaterialReturnGetPayload<{ select: typeof returnSelect }>;
function viewReturn(row: ReturnView) {
  return {...row,requestedAt:row.requestedAt.toISOString(),receivedAt:row.receivedAt?.toISOString()??null,
    lines:row.lines.map(line=>({...line,quantity:line.quantity.toString()}))};
}

export async function getProductionReturnOverview(actorId: string, page = 1) {
  if(!Number.isSafeInteger(page)||page<1||page>1000)fail("صفحه نامعتبر است.",400);
  const size=40;
  const [kitRows, total, requests, locations] = await Promise.all([
    prisma.materialIssueKit.findMany({where:{receiverUserId:actorId,status:"ACCEPTED"},orderBy:{createdAt:"desc"},take:60,select:kitSelect}),
    prisma.productionMaterialReturn.count({where:{requestedByUserId:actorId}}),
    prisma.productionMaterialReturn.findMany({where:{requestedByUserId:actorId},take:size,skip:(page-1)*size,orderBy:[{requestedAt:"desc"},{id:"desc"}],select:returnSelect}),
    prisma.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},take:250,select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouse:{name:"asc"}},{code:"asc"}]}),
  ]);
  const activeKitIds = new Set(requests.filter(r=>r.status!=="REJECTED").map(r=>r.kitId));
  // Active returns outside the requested page must still block another request.
  const existing = kitRows.length ? await prisma.productionMaterialReturn.findMany({where:{kitId:{in:kitRows.map(x=>x.id)},status:{in:["REQUESTED","RECEIVED"]}},select:{kitId:true}}):[];
  existing.forEach(row=>activeKitIds.add(row.kitId));
  const candidates=kitRows.flatMap(kit=>{
    if(activeKitIds.has(kit.id))return [];
    if(!["RELEASED","IN_PROGRESS","COMPLETED"].includes(kit.workOrder.status))return [];
    const final=kit.stationHandoffs[kit.stationHandoffs.length-1];
    if(!final || final.assignment.session.supervisorUserId!==actorId)return [];
    try {
      const lines=remainingForKit(kit);
      if(!lines.some(l=>l.quantity!=="0"))return [];
      return [{kitId:kit.id,sequence:kit.sequence,orderNumber:kit.workOrder.orderNumber,
        lines:lines.map(l=>{const source=kit.lines.find(x=>x.id===l.kitLineId)!;return {...l,sku:source.item.sku,name:source.item.name,batchNumber:source.batch.batchNumber};})}];
    }catch{return [];}
  });
  return {candidates,requests:requests.map(viewReturn),locations,page,total,totalPages:Math.max(1,Math.ceil(total/size))};
}
export async function getWarehouseReturnOverview(page = 1, qrCode?: string) {
  if(qrCode && !RETURN_QR_PATTERN.test(qrCode))fail("QR جست‌وجو نامعتبر است.",400);
  if(!Number.isSafeInteger(page)||page<1||page>1000)fail("صفحه نامعتبر است.",400);
  const size=50;
  const [total, requests]=await Promise.all([
    prisma.productionMaterialReturn.count({where:qrCode?{qrCode}:undefined}),
    prisma.productionMaterialReturn.findMany({where:qrCode?{qrCode}:undefined,take:size,skip:(page-1)*size,orderBy:[{requestedAt:"desc"},{id:"desc"}],select:returnSelect}),
  ]);
  // Listing never discloses QR identifiers. A scanned QR must be supplied to resolve the exact request.
  return {requests:requests.map(row=>({...viewReturn(row),qrCode:qrCode?row.qrCode:null})),page,total,totalPages:Math.max(1,Math.ceil(total/size))};
}

/** Only the named kit receiver / final-stage supervisor can submit an exact signed return. */
export async function requestMaterialReturn(raw: unknown, actorId: string) {
  let input: ReturnType<typeof parseReturnRequest>;
  try { input=parseReturnRequest(raw); } catch(e){return fail(e instanceof Error?e.message:"درخواست نامعتبر است.",400);}
  return transaction(async tx=>{
    const [kit,location,existing]=await Promise.all([
      loadKit(tx,input.kitId),
      tx.stockLocation.findFirst({where:{id:input.destinationLocationId,isActive:true,warehouse:{isActive:true}},select:{id:true}}),
      tx.productionMaterialReturn.findMany({where:{kitId:input.kitId},select:{revision:true,status:true},orderBy:{revision:"desc"}}),
    ]);
    if(!kit)fail("کیت پیدا نشد.",404);
    if(!location)fail("محل انبار مقصد فعال نیست.");
    if(kit.receiverUserId!==actorId)fail("فقط مسئول شیفت تحویل‌گیرنده کیت می‌تواند درخواست برگشت دهد.",403);
    if(!["RELEASED","IN_PROGRESS","COMPLETED"].includes(kit.workOrder.status))fail("دستور تولید برای برگشت مواد فعال نیست.");
    const final=kit.stationHandoffs[kit.stationHandoffs.length-1];
    if(!final || final.assignment.session.supervisorUserId!==actorId)fail("تأیید مسئول شیفت آخرین ایستگاه الزامی است.",403);
    if(existing.some(x=>x.status!=="REJECTED"))fail("برای این کیت سند برگشت فعال یا دریافت‌شده وجود دارد.");
    const remaining=remainingForKit(kit);
    let quantities;
    try { quantities=assertExactReturn(remaining,input.lines); } catch(e){return fail(e instanceof Error?e.message:"مقادیر برگشتی نامعتبر است.",400);}
    const created=await tx.productionMaterialReturn.create({data:{
      qrCode:`RET-${randomUUID()}`,kitId:input.kitId,revision:(existing[0]?.revision??0)+1,
      destinationLocationId:location.id,requestedByUserId:actorId,requestNote:input.note,
      lines:{create:quantities.map(q=>{
        const source=kit.lines.find(x=>x.id===q.kitLineId)!;
        return {kitLineId:q.kitLineId,sourceBatchId:source.batchId,quantity:q.quantity};
      })},
    },select:{id:true,qrCode:true,status:true,revision:true}});
    await tx.auditLog.create({data:{actorUserId:actorId,action:"PRODUCTION_MATERIAL_RETURN_REQUESTED",entityType:"ProductionMaterialReturn",entityId:created.id,
      details:{kitId:kit.id,revision:created.revision,destinationLocationId:location.id,lines:quantities.length}}});
    return created;
  });
}

/** Warehouse receiver must scan the exact QR and independently count every item.
 * Atomic posting creates separate PENDING-quality return batches in QUARANTINE;
 * issued stock, prior receipt batches, and measurement certificates are untouched.
 */
export async function decideMaterialReturn(id:string,raw:unknown,actorId:string){
  try{identifier(id);}catch{return fail("شناسه سند برگشت معتبر نیست.",400);}
  let input:ReturnType<typeof parseReturnDecision>;
  try{input=parseReturnDecision(raw);}catch(e){return fail(e instanceof Error?e.message:"تصمیم نامعتبر است.",400);}
  return transaction(async tx=>{
    const row=await tx.productionMaterialReturn.findUnique({where:{id},include:{
      destinationLocation:{select:{id:true,isActive:true,warehouse:{select:{isActive:true}}}},
      lines:{include:{kitLine:{select:{id:true,itemId:true,batchId:true,item:{select:{baseUnit:true}}}}}},
    }});
    if(!row||row.status!=="REQUESTED")fail("سند برگشت در انتظار دریافت پیدا نشد.");
    if(row.qrCode!==input.qrCode)fail("کد QR با سند انتخاب‌شده مطابقت ندارد.",403);
    if(row.requestedByUserId===actorId)fail("درخواست‌کننده نمی‌تواند برگشت خودش را تحویل انبار بگیرد.",403);
    if(!row.destinationLocation.isActive||!row.destinationLocation.warehouse.isActive)fail("انبار مقصد دیگر فعال نیست.");
    // Rejected requests remain rejectable even if the source production workflow
    // was corrected after filing. Only stock-posting requires a valid signed chain.
    let checked: { kitLineId:string; quantity:string }[]=[];
    if(input.decision==="RECEIVED"){
      const kit=await loadKit(tx,row.kitId);
      if(!kit||kit.status!=="ACCEPTED")fail("کیت دیگر معتبر نیست.");
      const remainder=remainingForKit(kit);
      try{checked=assertExactReturn(remainder,row.lines.map(l=>({kitLineId:l.kitLineId,quantity:l.quantity.toString()})));}
      catch(e){return fail(e instanceof Error?e.message:"سابقه مصرف تغییر کرده است.");}
    }
    if(input.lines.length!==row.lines.length||new Set(input.lines.map(l=>l.kitLineId)).size!==row.lines.length)fail("تمام مواد باید دوباره شمارش شوند.",400);
    const seen=new Map(input.lines.map(l=>[l.kitLineId,l.quantity]));
    let countMatches=true;
    for(const line of row.lines){
      const observed=seen.get(line.kitLineId);
      if(observed===undefined)fail("ردیف شمارش‌شده متعلق به این سند نیست.",400);
      const unit=line.kitLine.item.baseUnit as Unit;
      let parsed;
      try{parsed=parseQuantity(observed,unit,false);}
      catch{return fail("مقدار شمارش واقعی عدد معتبر با واحد کالا نیست.",400);}
      if(parsed!==parseQuantity(line.quantity.toString(),unit,false)) countMatches=false;
    }
    // Zero-valued lines are allowed in a complete request, so compare with fixed decimals.
    if(input.decision==="RECEIVED"&&!countMatches)fail("شمارش واقعی با مانده اظهارشده برابر نیست؛ سند را رد کنید و پس از رسیدگی مجدد صادر کنید.");
    const updated=await tx.productionMaterialReturn.updateMany({where:{id,status:"REQUESTED"},data:{status:input.decision,receivedByUserId:actorId,receivedAt:new Date(),reviewNote:input.note}});
    if(updated.count!==1)fail("سند قبلاً تعیین تکلیف شده است.");
    let postedCount=0;
    if(input.decision==="RECEIVED"){
      for(const l of checked){
        if(l.quantity==="0")continue;
        const original=row.lines.find(x=>x.kitLineId===l.kitLineId)!;
        if(original.sourceBatchId!==original.kitLine.batchId)fail("هویت بچ ارسالی با منبع کیت مغایرت دارد.");
        const returnedBatch=await tx.batch.create({data:{itemId:original.kitLine.itemId,batchNumber:`RTR-${randomUUID()}`,qualityStatus:"PENDING"},select:{id:true}});
        await tx.stockBalance.create({data:{itemId:original.kitLine.itemId,locationId:row.destinationLocationId,batchId:returnedBatch.id,status:"QUARANTINE",quantity:l.quantity}});
        await tx.stockMovement.create({data:{itemId:original.kitLine.itemId,batchId:returnedBatch.id,
          destinationLocationId:row.destinationLocationId,sourceLocationId:null,movementType:"RETURN",quantity:l.quantity,status:"POSTED",postedAt:new Date(),
          referenceType:RETURN_REFERENCE_TYPE,referenceId:row.id,description:`Production kit ${row.kitId}; kit line ${l.kitLineId}; original batch ${original.sourceBatchId}`,
        }});
        const linked=await tx.productionMaterialReturnLine.updateMany({where:{id:original.id,returnId:row.id,receivedBatchId:null},data:{receivedBatchId:returnedBatch.id}});
        if(linked.count!==1)fail("دوباره‌ثبت بچ برگشتی مسدود شد.");
        postedCount++;
      }
    }
    await tx.auditLog.create({data:{actorUserId:actorId,action:input.decision==="RECEIVED"?"PRODUCTION_MATERIAL_RETURN_RECEIVED":"PRODUCTION_MATERIAL_RETURN_REJECTED",
      entityType:"ProductionMaterialReturn",entityId:row.id,details:{kitId:row.kitId,destinationLocationId:row.destinationLocationId,
        newQuarantineBatches:postedCount,note:input.note,quantitiesMatched:countMatches}}});
    return {id:row.id,status:input.decision,newQuarantineBatches:postedCount};
  });
}
