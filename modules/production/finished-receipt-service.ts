import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { parseQuantity } from "./execution-policy";
import { FINISHED_REQUEST, FINISHED_RECEIVE, FINISHED_QUALITY, FinishedReceiptError, fail, checked, parseFinishedQr, parseFinishedAction, assertFinishedEvidence, assertIndependent, assertExactCount, assertQuarantine } from "./finished-receipt-policy";
const base=["production.work_order.view","warehouse.stock.view","items.items.view"];
async function access(tx:Prisma.TransactionClient,actor:string){
 const grants=await Promise.all([...base,FINISHED_REQUEST,FINISHED_RECEIVE,FINISHED_QUALITY].map(permission=>checkPermission({userId:actor,permission},tx)));
 const all=grants.map(g=>g.allowed&&g.scopes.includes("ALL"));
 if(!all.slice(0,3).every(Boolean)||!all.slice(3).some(Boolean))fail("مجوز سراسری تولید، انبار، کالا و عملیات تحویل لازم است.",403);
 return {request:all[3],receive:all[4],quality:all[5]};
}
async function transaction<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>){
 for(let i=0;i<3;i++)try{return await prisma.$transaction(fn,{isolationLevel:"Serializable",timeout:20000});}catch(e){const code=e&&typeof e==="object"&&"code" in e?e.code:null;if(code==="P2034"&&i<2)continue;if(code==="P2034"||code==="P2002")fail("تداخل هم‌زمان یا ثبت تکراری؛ مجدداً استعلام کنید.");throw e;}
 return fail("عملیات ثبت نشد.");
}
const kitSelect={id:true,status:true,receiverUserId:true,targetFinishedPieces:true,sequence:true,workOrderId:true,
 workOrder:{select:{orderNumber:true,status:true,plannedQuantity:true,productProfileId:true,routingVersionId:true,_count:{select:{productionRuns:true}},
  productProfile:{select:{item:{select:{id:true,sku:true,name:true,baseUnit:true,itemType:true,isActive:true}}}},
  bomVersion:{select:{productProfileId:true,status:true,lines:{take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{baseUnit:true}}}}}},
  routingVersion:{select:{productProfileId:true,status:true,steps:{take:31,orderBy:{sequence:"asc" as const},select:{id:true,sequence:true,inputUnit:true,outputUnit:true,incomingMultiplier:true,independentQcRequired:true,qualityPlan:{select:{required:true}}}}}},
 }},
 lines:{take:101,select:{id:true,itemId:true,batchId:true,quantity:true,item:{select:{baseUnit:true}},batch:{select:{itemId:true}}}},
 stationHandoffs:{take:31,orderBy:{sequence:"asc" as const},select:{id:true,routingStepId:true,sequence:true,status:true,inputUnit:true,inputQuantity:true,outputUnit:true,goodQuantity:true,rejectedQuantity:true,offeredByUserId:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,acceptedAt:true,submittedAt:true,verifiedAt:true,
  assignment:{select:{operatorUserId:true,routingStepId:true,session:{select:{supervisorUserId:true,workOrderId:true}}}},
  qualityInspections:{take:1,orderBy:{revision:"desc" as const},select:{released:true,inspectorUserId:true,proposedGood:true,proposedRejected:true,planStepId:true}},
  materialReports:{take:21,orderBy:{revision:"desc" as const},select:{id:true,revision:true,status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true,lines:{take:101,select:{kitLineId:true,consumedQuantity:true,scrapQuantity:true,observedRemaining:true}}}},
 }},
 materialReturns:{take:101,select:{status:true,requestedByUserId:true,receivedByUserId:true,receivedAt:true,lines:{take:101,select:{kitLineId:true,sourceBatchId:true,receivedBatchId:true,quantity:true}}}},
} as const;
type Kit=Prisma.MaterialIssueKitGetPayload<{select:typeof kitSelect}>;
function evidence(k:Kit){
 const o=k.workOrder,item=o.productProfile.item,steps=o.routingVersion.steps;
 if(k.lines.length>100||k.stationHandoffs.length>30||steps.length>30||o.bomVersion.lines.length>100||k.materialReturns.length>100||k.materialReturns.some(r=>r.lines.length>100)||k.stationHandoffs.some(h=>h.materialReports.length>20||h.materialReports.some(r=>r.lines.length>100)))fail("حجم شواهد بیش از محدوده بررسی است.",422);
 return assertFinishedEvidence({orderStatus:o.status,routeStatus:o.routingVersion.status,itemType:item.itemType,itemActive:item.isActive,legacyRuns:o._count.productionRuns,
  material:{status:k.status,targetFinishedPieces:k.targetFinishedPieces,productUnit:item.baseUnit,
   bom:{status:o.bomVersion.status,matchesProduct:o.bomVersion.productProfileId===o.productProfileId,lines:o.bomVersion.lines.map(l=>({itemId:l.componentItemId,unit:l.componentItem.baseUnit,quantity:l.quantity.toString(),wastePercentage:l.wastePercentage.toString(),optional:l.isOptional}))},
   route:{matchesProduct:o.routingVersion.productProfileId===o.productProfileId,steps},
   lines:k.lines.map(l=>({id:l.id,itemId:l.itemId,batchId:l.batchId,batchItemId:l.batch.itemId,unit:l.item.baseUnit,quantity:l.quantity.toString()})),
   stages:k.stationHandoffs.map(s=>({id:s.id,routingStepId:s.routingStepId,sequence:s.sequence,status:s.status,outputUnit:s.outputUnit,good:s.goodQuantity?.toString()??null,rejected:s.rejectedQuantity?.toString()??null,acceptedBy:s.acceptedByUserId,submittedBy:s.submittedByUserId,verifiedBy:s.verifiedByUserId,operatorId:s.assignment.operatorUserId,supervisorId:s.assignment.session.supervisorUserId,reports:s.materialReports.map(r=>({id:r.id,revision:r.revision,status:r.status,reporter:r.reportedByUserId,reviewer:r.reviewedByUserId,reviewed:!!r.reviewedAt,lines:r.lines.map(l=>({kitLineId:l.kitLineId,consumed:l.consumedQuantity.toString(),scrap:l.scrapQuantity.toString(),observed:l.observedRemaining.toString()}))}))})),
   returns:k.materialReturns.map(r=>({status:r.status,requestedBy:r.requestedByUserId,receivedBy:r.receivedByUserId,received:!!r.receivedAt,lines:r.lines.map(l=>({...l,quantity:l.quantity.toString()}))})),
  },steps:steps.map(s=>({...s,incomingMultiplier:s.incomingMultiplier?.toString()??null,required:s.independentQcRequired||!!s.qualityPlan?.required,planExists:!!s.qualityPlan})),
  stages:k.stationHandoffs.map(h=>{const q=h.qualityInspections[0];return {id:h.id,inputUnit:h.inputUnit,inputQuantity:h.inputQuantity.toString(),outputUnit:h.outputUnit,good:h.goodQuantity?.toString()??"",rejected:h.rejectedQuantity?.toString()??"",operator:h.assignment.operatorUserId,supervisor:h.assignment.session.supervisorUserId,verifier:h.verifiedByUserId,sender:h.offeredByUserId,matchesOrder:h.assignment.session.workOrderId===k.workOrderId&&(!h.assignment.routingStepId||h.assignment.routingStepId===h.routingStepId),signed:!!(h.acceptedAt&&h.submittedAt&&h.verifiedAt&&h.acceptedAt<=h.submittedAt&&h.submittedAt<=h.verifiedAt),inspection:q?{...q,proposedGood:q.proposedGood.toString(),proposedRejected:q.proposedRejected.toString()}:null};}),
 });
}
const receiptSelect={id:true,kitId:true,finalHandoffId:true,revision:true,itemId:true,destinationLocationId:true,quantity:true,status:true,batchId:true,requestedByUserId:true,receivedByUserId:true,inspectedByUserId:true,requestNote:true,receiptNote:true,qualityNote:true,requestedAt:true,receivedAt:true,inspectedAt:true,batch:{select:{batchNumber:true}},destinationLocation:{select:{name:true,warehouse:{select:{name:true}}}}} as const;
type Receipt=Prisma.ProductionFinishedReceiptGetPayload<{select:typeof receiptSelect}>;
function dto(r:Receipt){return {...r,quantity:r.quantity.toString(),requestedAt:r.requestedAt.toISOString(),receivedAt:r.receivedAt?.toISOString()??null,inspectedAt:r.inspectedAt?.toISOString()??null};}
async function findKit(tx:Prisma.TransactionClient,code:string){const k=await tx.materialIssueKit.findUnique({where:{qrCode:code},select:kitSelect});if(!k)fail("پک یافت نشد.",404);return k;}
async function location(tx:Prisma.TransactionClient,id:string){const loc=await tx.stockLocation.findFirst({where:{id,isActive:true,warehouse:{isActive:true}},select:{id:true}});if(!loc)fail("محل انبار فعال نیست.");return loc.id;}
async function orderLimit(tx:Prisma.TransactionClient,k:Kit,quantity:string,exclude?:string){
 const sum=await tx.productionFinishedReceipt.aggregate({where:{kit:{workOrderId:k.workOrderId},status:{not:"REJECTED"},...(exclude?{id:{not:exclude}}:{})},_sum:{quantity:true}});
 if(checked(()=>parseQuantity(sum._sum.quantity?.toString()??"0","PIECE",false)+parseQuantity(quantity,"PIECE")>parseQuantity(k.workOrder.plannedQuantity.toString(),"PIECE")))fail("مجموع اسناد از مقدار برنامه‌ریزی‌شده دستور بیشتر می‌شود.");
}
export async function scanFinished(actor:string,raw:string){const code=parseFinishedQr(raw);return transaction(async tx=>{
 const grants=await access(tx,actor),k=await findKit(tx,code);
 const receipts=await tx.productionFinishedReceipt.findMany({where:{kitId:k.id},select:receiptSelect,orderBy:{revision:"desc"},take:51});if(receipts.length>50)fail("تعداد نسخه‌های تحویل بیش از حد مجاز است.",422);
 const locations=grants.request?await tx.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouse:{name:"asc"}},{code:"asc"}],take:251}):[];
 let eligible:null|ReturnType<typeof evidence>=null,reason:string|null=null;
 try{eligible=evidence(k);}catch(e){if(!(e instanceof FinishedReceiptError))throw e;reason=e.message;}
 const latest=receipts[0];return {grants,kitId:k.id,sequence:k.sequence,order:k.workOrder.orderNumber,product:k.workOrder.productProfile.item.name,quantity:eligible?.quantity??null,reason,canRequest:grants.request&&eligible?.operator===actor&&(!latest||latest.status==="REJECTED"),locations:locations.slice(0,250),locationsTruncated:locations.length>250,receipts:receipts.map(dto)};
 });}
export async function actFinished(actor:string,raw:unknown){const input=parseFinishedAction(raw);return transaction(async tx=>{
 const grants=await access(tx,actor);
 if(input.action==="REQUEST"?!grants.request:input.action==="RECEIVE"||input.action==="REJECT_REQUEST"?!grants.receive:!grants.quality)fail("مجوز عملیات لازم است.",403);
 const k=await findKit(tx,input.qrCode),item=k.workOrder.productProfile.item;
 const latest=await tx.productionFinishedReceipt.findFirst({where:{kitId:k.id},select:receiptSelect,orderBy:{revision:"desc"}});
 if(input.action==="REQUEST"){
  const e=evidence(k);if(e.operator!==actor)fail("فقط اپراتور دریافت‌کننده ایستگاه نهایی مجاز به ارسال است.",403);
  if(latest&&latest.status!=="REJECTED")fail("سند فعال یا دریافت‌شده وجود دارد.");
  if((latest?.revision??0)>=50)fail("سقف بازبینی سند فرا رسیده است.");
  const dest=await location(tx,input.locationId);await orderLimit(tx,k,e.quantity);
  const row=await tx.productionFinishedReceipt.create({data:{kitId:k.id,finalHandoffId:e.finalId,revision:(latest?.revision??0)+1,itemId:item.id,destinationLocationId:dest,quantity:e.quantity,requestedByUserId:actor,requestNote:input.note},select:{id:true,status:true}});
  await tx.auditLog.create({data:{actorUserId:actor,action:"FINISHED_RECEIPT_REQUESTED",entityType:"ProductionFinishedReceipt",entityId:row.id,details:{kitId:k.id,quantity:e.quantity,locationId:dest,note:input.note}}});return row;
 }
 if(!latest||latest.id!==input.receiptId)fail("سند تغییر کرده یا متعلق به این QR نیست.");
 assertIndependent(actor,[latest.requestedByUserId,latest.receivedByUserId]);
 const now=new Date();
 // A rejected request is historical; no stock is created and a new revision may be requested.
 if(input.action==="REJECT_REQUEST"){
  if(latest.status!=="REQUESTED")fail("سند در انتظار دریافت نیست.");
  assertIndependent(actor,[k.receiverUserId,...k.stationHandoffs.flatMap(h=>[h.offeredByUserId,h.acceptedByUserId,h.submittedByUserId,h.verifiedByUserId,h.assignment.session.supervisorUserId,h.assignment.operatorUserId,h.qualityInspections[0]?.inspectorUserId??null])]);
  const updated=await tx.productionFinishedReceipt.updateMany({where:{id:latest.id,status:"REQUESTED"},data:{status:"REJECTED",receivedByUserId:actor,receivedAt:now,receiptNote:input.note}});if(updated.count!==1)fail("سند هم‌زمان تغییر کرده است.");
  await tx.auditLog.create({data:{actorUserId:actor,action:"FINISHED_RECEIPT_REJECTED",entityType:"ProductionFinishedReceipt",entityId:latest.id,details:{kitId:k.id,note:input.note}}});return {id:latest.id,status:"REJECTED" as const};
 }
 if(input.action==="RECEIVE"){
  if(latest.status!=="REQUESTED")fail("سند قبلاً تعیین تکلیف شده است.");
  const e=evidence(k);assertIndependent(actor,[...e.productionActors,k.receiverUserId]);
  if(latest.finalHandoffId!==e.finalId||latest.itemId!==item.id||latest.requestedByUserId!==e.operator)fail("هویت خروجی تغییر کرده است.");
  const quantity=latest.quantity.toString();assertExactCount(e.quantity,quantity);assertExactCount(quantity,input.quantity);
  await location(tx,latest.destinationLocationId);await orderLimit(tx,k,quantity,latest.id);
  const batch=await tx.batch.create({data:{itemId:item.id,batchNumber:`FG-${randomUUID()}`,qualityStatus:"PENDING"},select:{id:true}});
  await tx.stockBalance.create({data:{itemId:item.id,locationId:latest.destinationLocationId,batchId:batch.id,status:"QUARANTINE",quantity}});
  await tx.stockMovement.create({data:{itemId:item.id,batchId:batch.id,sourceLocationId:null,destinationLocationId:latest.destinationLocationId,movementType:"PRODUCTION_OUTPUT",quantity,referenceType:"ProductionFinishedReceipt",referenceId:latest.id,description:"Verified finished pack receipt",status:"POSTED",postedAt:now}});
  const updated=await tx.productionFinishedReceipt.updateMany({where:{id:latest.id,status:"REQUESTED"},data:{status:"RECEIVED",batchId:batch.id,receivedByUserId:actor,receivedAt:now,receiptNote:input.note}});if(updated.count!==1)fail("سند هم‌زمان تغییر کرده است.");
  await tx.auditLog.create({data:{actorUserId:actor,action:"FINISHED_RECEIPT_POSTED",entityType:"ProductionFinishedReceipt",entityId:latest.id,details:{kitId:k.id,batchId:batch.id,quantity,locationId:latest.destinationLocationId,note:input.note}}});return {id:latest.id,status:"RECEIVED" as const};
 }
 if(latest.status!=="RECEIVED"||!latest.batchId||!latest.receivedByUserId||!latest.receivedAt)fail("بچ دریافت‌شده در انتظار کیفیت نیست.");
 // Quality decision must not be made by any production participant or warehouse receiver.
 const e=evidence(k);assertIndependent(actor,[...e.productionActors,k.receiverUserId]);
 if(latest.finalHandoffId!==e.finalId||latest.itemId!==item.id||latest.requestedByUserId!==e.operator)fail("هویت خروجی تغییر کرده است.");
 const quantity=latest.quantity.toString();assertExactCount(e.quantity,quantity);if(input.action==="APPROVE_QUALITY")assertExactCount(quantity,input.quantity);
 await location(tx,latest.destinationLocationId);
 const batchId=latest.batchId;
 const [batch,balances,movements,reservations,receiptLines,returnLines,measurements,legacyOutputs,kitLines]=await Promise.all([
  tx.batch.findUnique({where:{id:batchId},select:{itemId:true,qualityStatus:true}}),tx.stockBalance.findMany({where:{batchId},take:2}),tx.stockMovement.findMany({where:{batchId},take:2}),tx.stockReservation.count({where:{batchId,isActive:true}}),tx.goodsReceiptLine.count({where:{batchId}}),tx.productionMaterialReturnLine.count({where:{receivedBatchId:batchId}}),tx.stockMeasurement.count({where:{batchId}}),tx.productionOutput.count({where:{batchId}}),tx.materialIssueKitLine.count({where:{batchId}}),
 ]);if(!batch)fail("بچ یافت نشد.");
 const balanceId=assertQuarantine({itemId:item.id,batchId,locationId:latest.destinationLocationId,receiptId:latest.id,quantity,batchItemId:batch.itemId,batchStatus:batch.qualityStatus,reservations,otherSources:receiptLines+returnLines+measurements+legacyOutputs+kitLines,balances:balances.map(b=>({...b,quantity:b.quantity.toString()})),movements:movements.map(m=>({...m,quantity:m.quantity.toString()}))});
 const approved=input.action==="APPROVE_QUALITY",status=approved?"APPROVED":"BLOCKED",stockStatus=approved?"AVAILABLE":"BLOCKED";
 const bs=await tx.stockBalance.updateMany({where:{id:balanceId,status:"QUARANTINE",quantity},data:{status:stockStatus}});if(bs.count!==1)fail("موجودی قرنطینه تغییر کرده است.");
 const bt=await tx.batch.updateMany({where:{id:batchId,qualityStatus:"PENDING"},data:{qualityStatus:approved?"APPROVED":"REJECTED"}});if(bt.count!==1)fail("کیفیت بچ قبلاً ثبت شده است.");
 const rs=await tx.productionFinishedReceipt.updateMany({where:{id:latest.id,status:"RECEIVED"},data:{status,inspectedByUserId:actor,inspectedAt:now,qualityNote:input.note}});if(rs.count!==1)fail("سند هم‌زمان تغییر کرده است.");
 await tx.auditLog.create({data:{actorUserId:actor,action:"FINISHED_RECEIPT_QUALITY_DECIDED",entityType:"ProductionFinishedReceipt",entityId:latest.id,details:{kitId:k.id,batchId,quantity,status,stockStatus,note:input.note}}});return {id:latest.id,status};
 });}
