import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { productionHolidaySchedule } from "./production-holiday-schedule";
import { assessCandidate, scheduleCovers } from "./assignment-planning-policy";
import { activeRate, approvedWindows, ApsError, APS_VIEW, planKits, type Kit, type Rate, type Slot, type parseApsQuery } from "./aps-policy";

import { verifyPreparedMaterials } from "./aps-material-policy";
import { KIT_REFERENCE_TYPE } from "../warehouse/material-kit-policy";
import { activeCapacity, activeCapacityQuery, assignmentCapacityConflict, type ApsCapacity } from "./aps-capacity-policy";
import { summarizeApsOrders } from "./aps-order-policy";
import { readAdaptiveRates } from "./aps-adaptive-reader";
import { compareApsScenarios, type CapacityBounds } from "./aps-comparison-policy";

import { buildApsDraft, type ApsDraft } from "./aps-draft-policy";
import type { DraftLock } from "./aps-policy";
import { selectResourceSuggestions, resourceBlockers, type ResourceCandidate } from "./aps-resource-policy";

import {buildSupplyScenario,type SupplyScenarioSnapshot} from "./aps-supply-scenario-policy";
import { buildRecovery, recoveryId } from "./aps-recovery-policy";
import { buildWipRecovery } from "./aps-wip-recovery-policy";
import { DEVIATION_LIMIT } from "./aps-deviation-policy";

const KIT_LIMIT=200, BOOKING_LIMIT=500, EVIDENCE_LIMIT=3000, OPERATOR_LIMIT=80;
const kitSelect={id:true,sequence:true,targetFinishedPieces:true,status:true,acceptedAt:true,
  _count:{select:{stationHandoffs:true,finishedReceipts:{where:{status:{in:["RECEIVED","APPROVED","BLOCKED"] as ("RECEIVED"|"APPROVED"|"BLOCKED")[]}}}}},
  workOrder:{select:{id:true,orderNumber:true,productProfileId:true,plannedStartAt:true,plannedEndAt:true,
    _count:{select:{productionRuns:true}},productProfile:{select:{item:{select:{name:true,isActive:true,baseUnit:true,itemType:true}}}},
    routingVersion:{select:{productProfileId:true,status:true,steps:{take:31,orderBy:{sequence:"asc" as const},select:{id:true,sequence:true,operationName:true,workCenterCode:true,inputUnit:true,outputUnit:true,incomingMultiplier:true,setupTimeMinutes:true,independentQcRequired:true,qualityPlan:{select:{required:true}}}}}},
  }},
} as const;
const bookingSelect={id:true,sessionId:true,machineId:true,operatorUserId:true,routingStepId:true,allocationMode:true,
  session:{select:{workOrderId:true,workDate:true,workShiftId:true,startsAt:true,endsAt:true,workOrder:{select:{status:true,routingVersionId:true}}}},
  machine:{select:{name:true,status:true,managedAssignments:true,workCenterCode:true}},
  operator:{select:{fullName:true,isActive:true,accessLevel:true,employeeProfile:{select:{employmentStatus:true}}}},
  routingStep:{select:{routingVersionId:true,workCenterCode:true,outputUnit:true}},
  _count:{select:{handoffs:true,downtimes:true}},
} as const;
function bound(length:number,max:number,message:string){if(length>max)throw new ApsError(message);}
export async function readAps(actor:string,query:ReturnType<typeof parseApsQuery>){
  return prisma.$transaction(tx=>readApsInTransaction(tx,actor,query),{isolationLevel:"RepeatableRead",timeout:30000});
}
export async function readApsComparison(actor:string,query:ReturnType<typeof parseApsQuery>,priority:readonly string[],adaptive=false){
  return prisma.$transaction(tx=>readApsInTransaction(tx,actor,{...query,scope:query.scope??"orders"},priority,undefined,false,undefined,adaptive),{isolationLevel:"RepeatableRead",timeout:30000});
}
export async function readApsDraft(actor:string,query:ReturnType<typeof parseApsQuery>,priority:readonly string[],locks:readonly DraftLock[]):Promise<ApsDraft>{
  const data=await prisma.$transaction(tx=>readApsInTransaction(tx,actor,{...query,scope:query.scope??"orders"},undefined,{priority,locks}),{isolationLevel:"RepeatableRead",timeout:30000});
  if(!data.draft)throw new ApsError("پیش‌نمایش دستی در دسترس نیست.");return data.draft;
}
export async function readApsResources(actor:string,query:ReturnType<typeof parseApsQuery>){
  const data=await prisma.$transaction(tx=>readApsInTransaction(tx,actor,{...query,scope:query.scope??"orders"},undefined,undefined,true),{isolationLevel:"RepeatableRead",timeout:30000});
  if(!data.resources)throw new ApsError("پیشنهاد منابع در دسترس نیست.");
  return {asOf:data.asOf,horizon:data.horizon,resources:data.resources};
}
export async function readApsRecovery(actor:string,query:ReturnType<typeof parseApsQuery>,baselineId:string){
  const id=recoveryId(baselineId);
  const data=await prisma.$transaction(tx=>readApsInTransaction(tx,actor,{...query,scope:"reserved"},undefined,undefined,false,undefined,false,id),{isolationLevel:"RepeatableRead",timeout:30000});
  if(!data.recovery)throw new ApsError("پیش‌نمایش جایگزین در دسترس نیست.");
  return data.recovery;
}
export async function readApsWipRecovery(actor:string,query:ReturnType<typeof parseApsQuery>,baselineId:string){
  const id=recoveryId(baselineId);
  const data=await prisma.$transaction(tx=>readApsInTransaction(tx,actor,{...query,scope:"reserved"},undefined,undefined,false,undefined,false,id,true),{isolationLevel:"RepeatableRead",timeout:30000});
  if(!data.wipRecovery)throw new ApsError("پیش‌نمایش ادامه تولید در دسترس نیست.");
  return data.wipRecovery;
}
export async function readApsInTransaction(tx:Prisma.TransactionClient,actor:string,query:ReturnType<typeof parseApsQuery>,comparisonPriority?:readonly string[],draftRequest?:{priority:readonly string[];locks:readonly DraftLock[]},suggestResources=false,supplySnapshot?:SupplyScenarioSnapshot,adaptive=false,recoveryBaselineId?:string,wipRecoveryRequested=false){
    const {now,horizon,buffer}=query;
    if(wipRecoveryRequested&&recoveryBaselineId===undefined)throw new ApsError("شناسه نسخه مصوب لازم است.",400);
    if(recoveryBaselineId!==undefined&&(query.scope!=="reserved"||comparisonPriority!==undefined||draftRequest!==undefined||suggestResources||supplySnapshot!==undefined||adaptive))throw new ApsError("بازبرنامه‌ریزی فقط پیش‌نمایش مستقل است.",400);
    if(adaptive&&(comparisonPriority===undefined||draftRequest!==undefined||suggestResources||supplySnapshot!==undefined))throw new ApsError("یادگیری فقط در مقایسه مستقل مجاز است.",400);
    if(supplySnapshot&&(query.scope!=="reserved"||comparisonPriority!==undefined||draftRequest!==undefined||suggestResources))throw new ApsError("سناریوی تأمین فقط برای پیش‌نمایش مستقل مجاز است.",400);
    const grants=await Promise.all(["production.work_order.view",APS_VIEW,...(query.scope==="reserved"?["warehouse.stock.view","items.items.view"]:[])].map(permission=>checkPermission({userId:actor,permission},tx)));
    if(grants.some(g=>!g.allowed||!g.scopes.includes("ALL")))throw new ApsError("مجوز سراسری برنامه‌ریزی تولید لازم است.",403);
    // Keep all selected orders' kits and all overlapping bookings in the same read snapshot.
    // Do not filter other machine/operator reservations away before checking conflicts.
    const rows=await tx.materialIssueKit.findMany({where:{status:{in:["PREPARED","WAITING_MATERIALS","ISSUED","ACCEPTED"]},workOrder:{status:{in:["RELEASED","IN_PROGRESS"]}}},select:kitSelect,orderBy:[{workOrderId:"asc"},{sequence:"asc"},{id:"asc"}],take:KIT_LIMIT+1});
    bound(rows.length,KIT_LIMIT,"بیش از ۲۰۰ پک فعال؛ برنامه ناقص منتشر نمی‌شود.");
    const kits:Kit[]=rows.map(k=>{const o=k.workOrder,r=o.routingVersion,item=o.productProfile.item;return {id:k.id,sequence:k.sequence,orderId:o.id,orderNumber:o.orderNumber,product:item.name,target:k.targetFinishedPieces,status:k.status==="ACCEPTED"&&(!k.acceptedAt||k.acceptedAt>now)?"UNVERIFIED_ACCEPTANCE":k.status,started:k._count.stationHandoffs>0,received:k._count.finishedReceipts>0,routeValid:item.isActive&&item.itemType==="FINISHED_GOOD"&&r.productProfileId===o.productProfileId&&["APPROVED","OBSOLETE"].includes(r.status),legacyRuns:o._count.productionRuns,productUnit:item.baseUnit,earliest:o.plannedStartAt,due:o.plannedEndAt,steps:r.steps.map(s=>({id:s.id,sequence:s.sequence,name:s.operationName,inputUnit:s.inputUnit,outputUnit:s.outputUnit,incomingMultiplier:s.incomingMultiplier?.toString()??null,setupMinutes:s.setupTimeMinutes?.toString()??null,workCenterCode:s.workCenterCode,qcReady:!s.independentQcRequired||s.qualityPlan?.required===true}))};});
    const bookings=await tx.productionMachineAssignment.findMany({where:{session:{startsAt:{lt:horizon},endsAt:{gt:now}}},select:bookingSelect,orderBy:[{sessionId:"asc"},{id:"asc"}],take:BOOKING_LIMIT+1});
    bound(bookings.length,BOOKING_LIMIT,"بیش از ۵۰۰ تخصیص در افق؛ بازه کوتاه‌تری انتخاب کنید.");
    const orderIds=new Set(kits.map(k=>k.orderId));
    const candidates=bookings.filter(b=>orderIds.has(b.session.workOrderId)&&b.session.startsAt>=now&&b.routingStepId!==null&&b.allocationMode!=="LEGACY");
    const operators=[...new Set(candidates.map(b=>b.operatorUserId))],machines=[...new Set(candidates.map(b=>b.machineId))],steps=[...new Set(candidates.flatMap(b=>b.routingStepId?[b.routingStepId]:[]))];
    bound(operators.length,OPERATOR_LIMIT,"بیش از ۸۰ اپراتور در افق برنامه‌ریزی.");
    const slots:Slot[]=[];
    let adaptiveStandards:Rate[]=[];
    const bounds=new Map<string,CapacityBounds>();
    const diagnostics:Record<string,number>={};
    const reject=(reason:string)=>{diagnostics[reason]=(diagnostics[reason]??0)+1;};
    if(candidates.length){
      const [qualifications,capacities,memberships,segments,rateRows,operatorGrants]=await Promise.all([
        tx.productionOperatorQualification.findMany({where:{enabled:true,operatorUserId:{in:operators},machineId:{in:machines},routingStepId:{in:steps}},select:{operatorUserId:true,machineId:true,routingStepId:true},take:EVIDENCE_LIMIT+1}),
        tx.productionOperatorCapacity.findMany({where:{operatorUserId:{in:operators}},select:{operatorUserId:true,maxMachines:true}}),
        tx.employeeAssignment.findMany({where:{userId:{in:operators},status:"ACTIVE",startDate:{lte:horizon},OR:[{endDate:null},{endDate:{gte:now}}]},select:{userId:true,startDate:true,endDate:true},take:EVIDENCE_LIMIT+1}),
        tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:{in:operators},status:"APPROVED"},startsAt:{lt:horizon},endsAt:{gt:now}},select:{schedule:{select:{employeeUserId:true}},workDate:true,workShiftId:true,startsAt:true,endsAt:true},take:EVIDENCE_LIMIT+1}),
        tx.productionOperationStandard.findMany({where:{machineId:{in:machines},routingStepId:{in:steps},status:{in:["ACTIVE","RETIRED"]},activatedAt:{lte:now}},select:{id:true,machineId:true,routingStepId:true,status:true,outputUnit:true,goodPerHour:true,minGoodPerHour:true,maxGoodPerHour:true,version:true,activatedAt:true,createdByUserId:true,approvedByUserId:true},take:EVIDENCE_LIMIT+1}),
        Promise.all(operators.map(async id=>({id,allowed:(await checkPermission({userId:id,permission:"production.work_order.view"},tx)).allowed}))),
      ]);
      for(const r of [qualifications,memberships,segments,rateRows])bound(r.length,EVIDENCE_LIMIT,"شواهد صلاحیت، شیفت یا استاندارد بیش از سقف است.");
      const rates:Rate[]=rateRows.map(r=>({id:r.id,machineId:r.machineId,stepId:r.routingStepId,status:r.status,unit:r.outputUnit,rate:r.goodPerHour.toString(),version:r.version,activated:r.activatedAt,creator:r.createdByUserId,approver:r.approvedByUserId}));
      if(adaptive)adaptiveStandards=rates;
      if(comparisonPriority!==undefined)for(const r of rateRows)bounds.set(r.id,{min:r.minGoodPerHour?.toString()??null,max:r.maxGoodPerHour?.toString()??null});
      const holidayCache=new Map<string,Awaited<ReturnType<typeof productionHolidaySchedule>>>();
      for(const b of candidates){
        const s=b.session,r=b.routingStep;
        if(!r||!b.routingStepId||!Number.isFinite(+s.startsAt)||!Number.isFinite(+s.endsAt)||s.startsAt>=s.endsAt||+s.endsAt-+s.startsAt>16*3600000){reject("INVALID_SESSION");continue;}
        if(b._count.handoffs||b._count.downtimes){reject("USED_ASSIGNMENT");continue;}
        if(bookings.some(other=>other.id!==b.id&&other.operatorUserId===b.operatorUserId&&other.session.startsAt<s.endsAt&&other.session.endsAt>s.startsAt&&(other._count.handoffs>0||other._count.downtimes>0))){reject("OPERATOR_USED_ASSIGNMENT");continue;}
        const cacheKey=JSON.stringify([b.operatorUserId,s.workDate,s.startsAt,s.endsAt]);
        if(!holidayCache.has(cacheKey))holidayCache.set(cacheKey,await productionHolidaySchedule(tx,b.operatorUserId,s));
        const holiday=holidayCache.get(cacheKey);
        const ownSegments=holiday ? holiday.segments : segments.filter(x=>x.schedule.employeeUserId===b.operatorUserId&&+x.workDate===+s.workDate&&x.workShiftId===s.workShiftId&&x.startsAt<s.endsAt&&x.endsAt>s.startsAt);
        const windows=approvedWindows(ownSegments.map(x=>({start:x.startsAt,end:x.endsAt})),s.startsAt,s.endsAt);
        const decision=assessCandidate({sessionId:b.sessionId,machineId:b.machineId,operatorUserId:b.operatorUserId,machineActive:b.machine.status==="ACTIVE",machineManaged:b.machine.managedAssignments,orderActive:["RELEASED","IN_PROGRESS"].includes(s.workOrder.status),stepMatches:r.routingVersionId===s.workOrder.routingVersionId&&r.outputUnit==="PIECE"&&!!r.workCenterCode&&r.workCenterCode===b.machine.workCenterCode,
          operatorActive:b.operator.isActive&&b.operator.accessLevel==="ERP"&&(!b.operator.employeeProfile||b.operator.employeeProfile.employmentStatus==="ACTIVE")&&memberships.some(m=>m.userId===b.operatorUserId&&m.startDate<=s.startsAt&&(!m.endDate||m.endDate>=s.endsAt))&&operatorGrants.some(g=>g.id===b.operatorUserId&&g.allowed),qualified:qualifications.some(q=>q.operatorUserId===b.operatorUserId&&q.machineId===b.machineId&&q.routingStepId===b.routingStepId),scheduleCovered:windows.length>0&&scheduleCovers(ownSegments,s.startsAt,s.endsAt,now),sessionEnded:false,live:false,present:false,maxMachines:capacities.find(c=>c.operatorUserId===b.operatorUserId)?.maxMachines??1,bookings:bookings.filter(other=>other.id!==b.id&&other.session.startsAt<s.endsAt&&other.session.endsAt>s.startsAt)});
        if(!decision.eligible){for(const reason of decision.reasons)reject(reason);continue;}
        const rate=activeRate(rates,b.machineId,b.routingStepId,now);
        if(!rate){reject("NO_ACTIVE_RATE");continue;}
        for(const window of windows)slots.push({id:b.id,orderId:s.workOrderId,stepId:b.routingStepId,machineId:b.machineId,machine:b.machine.name,operatorId:b.operatorUserId,operator:b.operator.fullName,sessionId:b.sessionId,start:window.start,end:window.end,rate:rate.rate,standardId:rate.id,version:rate.version});
      }
    }
    bound(slots.length,EVIDENCE_LIMIT,"تعداد پنجره‌های زمانی بیش از سقف است.");
    // The order-level view explicitly includes orders without active kits. Same snapshot as capacity.
    const orders=query.scope!==undefined?await tx.workOrder.findMany({where:{status:{in:["PLANNED","RELEASED","IN_PROGRESS","PAUSED"]}},take:201,orderBy:[{plannedEndAt:"asc"},{orderNumber:"asc"},{id:"asc"}],select:{id:true,orderNumber:true,status:true,plannedQuantity:true,productProfileId:true,
      productProfile:{select:{item:{select:{name:true,baseUnit:true,isActive:true,itemType:true}}}},
      bomVersion:{select:{productProfileId:true,status:true,lines:{take:101,select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}},
      materialKits:{where:{status:{not:"CANCELLED"}},take:101,orderBy:{sequence:"asc"},select:{id:true,sequence:true,targetFinishedPieces:true,status:true}},_count:{select:{productionRuns:true}}
    }}):null;
    const orderInputs=orders===null?undefined:orders.map(o=>({id:o.id,orderNumber:o.orderNumber,product:o.productProfile.item.name,productUnit:o.productProfile.item.baseUnit,productActive:o.productProfile.item.isActive&&o.productProfile.item.itemType==="FINISHED_GOOD",status:o.status,plannedQuantity:o.plannedQuantity.toString(),bomStatus:o.bomVersion.status,bomValid:o.bomVersion.productProfileId===o.productProfileId&&o.bomVersion.lines.length<=100&&o.bomVersion.lines.every(l=>!l.isOptional&&l.componentItem.isActive),materials:o.bomVersion.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()})),legacyRuns:o._count.productionRuns,kits:o.materialKits.map(k=>({id:k.id,sequence:k.sequence,target:k.targetFinishedPieces,status:k.status}))}));
    let verified: Set<string>|undefined;
    if(query.scope==="reserved"){
      const preparedIds=kits.filter(k=>k.status==="PREPARED"&&!k.started&&!k.received).map(k=>k.id);
      verified=new Set<string>();
      if(preparedIds.length){
        const evidence=await tx.materialIssueKit.findMany({where:{id:{in:preparedIds},status:"PREPARED"},take:201,select:{id:true,workOrderId:true,sequence:true,targetFinishedPieces:true,status:true,sourceLocationId:true,issuedAt:true,issuedByUserId:true,acceptedAt:true,sourceLocation:{select:{isActive:true,warehouse:{select:{isActive:true}}}},lines:{take:101,orderBy:{lineNumber:"asc"},select:{id:true,lineNumber:true,itemId:true,batchId:true,reservationId:true,quantity:true}}}});
        bound(evidence.length,200,"شواهد کیت بیش از سقف است.");
        bound(evidence.reduce((n,k)=>n+k.lines.length,0),2000,"ردیف مواد کیت‌ها بیش از سقف است.");
        const locationIds=[...new Set(evidence.map(k=>k.sourceLocationId))],itemIds=[...new Set(evidence.flatMap(k=>k.lines.map(l=>l.itemId)))];
        const [balances,holds,moves]=await Promise.all([
          tx.stockBalance.findMany({where:{locationId:{in:locationIds},itemId:{in:itemIds},status:"AVAILABLE",quantity:{gt:0}},take:5001,select:{itemId:true,locationId:true,batchId:true,quantity:true,batch:{select:{itemId:true,qualityStatus:true}},measurements:{where:{status:"APPROVED"},take:2,select:{status:true,verifiedRemaining:true,unverifiedBookQuantity:true}}}}),
          tx.stockReservation.findMany({where:{isActive:true,OR:[{locationId:{in:locationIds},itemId:{in:itemIds}},{referenceType:KIT_REFERENCE_TYPE,referenceId:{in:preparedIds}}]},take:5001,select:{id:true,itemId:true,batchId:true,locationId:true,referenceType:true,referenceId:true,isActive:true,quantity:true}}),
          tx.stockMovement.findMany({where:{referenceType:KIT_REFERENCE_TYPE,referenceId:{in:preparedIds}},take:5001,select:{referenceId:true}}),
        ]);
        bound(moves.length,5000,"سوابق حواله بیش از سقف است.");
        verified=verifyPreparedMaterials(orderInputs??[],evidence,balances,holds,moves.flatMap(m=>m.referenceId?[m.referenceId]:[]));
      }
    }
    const active=await tx.productionApsBaseline.findMany(activeCapacityQuery);
    const capacity=activeCapacity(active);
    const result=planKits(kits,slots,now,horizon,buffer,verified,capacity);
    const orderCoverage=orderInputs===undefined?undefined:summarizeApsOrders(orderInputs,result.kits,verified);
    const learned=adaptive?await readAdaptiveRates(tx,slots,adaptiveStandards,now):undefined;
    const comparison=comparisonPriority===undefined?undefined:compareApsScenarios({kits,slots,now,horizon,buffer,verified,capacity,bounds,priorityNumbers:comparisonPriority,orders:orderInputs??[],standard:result,adaptive:learned});
    const draft=draftRequest===undefined?undefined:buildApsDraft({kits,slots,now,horizon,buffer,verified,capacity,orders:orderInputs??[],...draftRequest});
    const resources=suggestResources?await suggestAdditionalResources(tx,kits,slots,bookings.map(b=>({machineId:b.machineId,operatorId:b.operatorUserId,start:b.session.startsAt,end:b.session.endsAt})),capacity,query,result,orderInputs??[],verified):undefined;
    const supplyScenario=supplySnapshot===undefined?undefined:buildSupplyScenario({kits,slots,orders:orderInputs??[],now,horizon,buffer,verified:verified??new Set<string>(),capacity,standard:result,snapshot:supplySnapshot});
    let recovery:ReturnType<typeof buildRecovery>|undefined;
    let wipRecovery:ReturnType<typeof buildWipRecovery>|undefined;
    if(recoveryBaselineId!==undefined){
      const baseline=await tx.productionApsBaseline.findUnique({where:{id:recoveryId(recoveryBaselineId)},select:{id:true,workOrderId:true,revokedAt:true,approvedAt:true,firstAt:true,finishAt:true,evidence:true,workOrder:{select:{orderNumber:true,status:true,plannedQuantity:true,plannedEndAt:true}}}});
      if(!baseline||baseline.revokedAt||!capacity.orderIds.has(baseline.workOrderId))throw new ApsError("نسخه مصوب فعال یافت نشد.",409);
      const targetSlots=slots.filter(s=>s.orderId===baseline.workOrderId);
      const [history,leaves,downtimes]=await Promise.all([
        wipRecoveryRequested?Promise.resolve([]):tx.materialIssueKit.findMany({where:{workOrderId:baseline.workOrderId},take:101,select:{id:true,_count:{select:{stationHandoffs:true,finishedReceipts:true,materialReturns:true}}}}),
        tx.leaveRequest.findMany({where:{employeeUserId:{in:[...new Set(targetSlots.map(s=>s.operatorId))]},status:"APPROVED",startAt:{lt:horizon},endAt:{gt:now}},take:EVIDENCE_LIMIT+1,select:{employeeUserId:true,startAt:true,endAt:true}}),
        tx.productionMachineDowntime.findMany({where:{assignment:{machineId:{in:[...new Set(targetSlots.map(s=>s.machineId))]}},status:{in:["REPORTED","CONFIRMED"]},startsAt:{lt:horizon},endsAt:{gt:now}},take:EVIDENCE_LIMIT+1,select:{assignment:{select:{machineId:true}},startsAt:true,endsAt:true}}),
      ]);
      const common={baseline:{...baseline,workOrder:{...baseline.workOrder,plannedQuantity:baseline.workOrder.plannedQuantity.toString()}},active,kits,orders:orderInputs??[],slots,blocks:[...leaves.map(l=>({operatorId:l.employeeUserId,start:l.startAt,end:l.endAt})),...downtimes.map(d=>({machineId:d.assignment.machineId,start:d.startsAt,end:d.endsAt}))],standard:result,now,horizon,buffer,verified:verified??new Set<string>()};
      if(wipRecoveryRequested){
        const [progress,actual,open]=await Promise.all([
          tx.materialIssueKit.findMany({where:{workOrderId:baseline.workOrderId},take:101,select:{id:true,workOrderId:true,sequence:true,targetFinishedPieces:true,status:true,acceptedAt:true,_count:{select:{stationHandoffs:true,finishedReceipts:true,materialReturns:true}}}}),
          tx.productionStationHandoff.findMany({where:{kit:{workOrderId:baseline.workOrderId}},take:DEVIATION_LIMIT+1,select:{id:true,kitId:true,routingStepId:true,assignmentId:true,sequence:true,status:true,inputUnit:true,outputUnit:true,inputQuantity:true,goodQuantity:true,rejectedQuantity:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,acceptedAt:true,submittedAt:true,verifiedAt:true,assignment:{select:{machineId:true,operatorUserId:true,sessionId:true,routingStepId:true,session:{select:{workOrderId:true}}}}}}),
          tx.productionStationHandoff.findMany({where:{status:{in:["OFFERED","ACCEPTED","SUBMITTED"]},assignment:{OR:[{machineId:{in:[...new Set(targetSlots.map(s=>s.machineId))]}},{operatorUserId:{in:[...new Set(targetSlots.map(s=>s.operatorId))]}}]}},take:EVIDENCE_LIMIT+1,select:{assignment:{select:{machineId:true,operatorUserId:true}}}}),
        ]);
        bound(actual.length,DEVIATION_LIMIT,"سوابق اجرای دستور بیش از سقف است.");
        const reports=await tx.productionMaterialReport.findMany({where:{handoffId:{in:actual.map(h=>h.id)}},take:DEVIATION_LIMIT+1,select:{id:true,handoffId:true,revision:true,status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true,createdAt:true}});
        wipRecovery=buildWipRecovery({...common,history:progress,materialReports:reports,handoffs:actual.map(h=>({id:h.id,kitId:h.kitId,routingStepId:h.routingStepId,assignmentId:h.assignmentId,sequence:h.sequence,status:h.status,inputUnit:h.inputUnit,outputUnit:h.outputUnit,input:h.inputQuantity.toString(),good:h.goodQuantity?.toString()??null,rejected:h.rejectedQuantity?.toString()??null,acceptedByUserId:h.acceptedByUserId,submittedByUserId:h.submittedByUserId,verifiedByUserId:h.verifiedByUserId,acceptedAt:h.acceptedAt,submittedAt:h.submittedAt,verifiedAt:h.verifiedAt,assignment:h.assignment})),openResources:open.map(h=>({machineId:h.assignment.machineId,operatorId:h.assignment.operatorUserId}))});
      }else recovery=buildRecovery({...common,history});
    }
    return {...result,...(wipRecovery===undefined?{}:{wipRecovery}),...(recovery===undefined?{}:{recovery}),...(supplyScenario===undefined?{}:{supplyScenario}),...(resources===undefined?{}:{resources}),...(draft===undefined?{}:{draft}),...(comparison===undefined?{}:{comparison}),...(orderCoverage===undefined?{}:{orderCoverage}),...(verified===undefined?{}:{verifiedPreparedCount:verified.size}),asOf:now.toISOString(),horizon:horizon.toISOString(),days:query.days,buffer,activeBaselineCount:capacity.orderIds.size,bookingCount:bookings.length,candidateCount:candidates.length,slotCount:slots.length,diagnostics:Object.entries(diagnostics).map(([reason,count])=>({reason,count})),mode:"READ_ONLY_SCENARIO" as const};
}

// Separate, non-approvable simulation. All new candidates occupy an entire existing session.
async function suggestAdditionalResources(tx:Prisma.TransactionClient,kits:readonly Kit[],slots:readonly Slot[],bookings:readonly {machineId:string;operatorId:string;start:Date;end:Date}[],capacity:ApsCapacity,query:ReturnType<typeof parseApsQuery>,before:ReturnType<typeof planKits>,orders:Parameters<typeof summarizeApsOrders>[0],verified?:ReadonlySet<string>){
  const {now,horizon,buffer}=query;
  const missing=new Set(before.kits.filter(k=>k.reason==='NO_SLOT').map(k=>k.orderId));
  const needed=new Map(kits.filter(k=>missing.has(k.orderId)).map(k=>[k.orderId,k]));
  const candidates:ResourceCandidate[]=[];
  const diagnostics:Record<string,number>={};
  const reject=(r:string)=>{diagnostics[r]=(diagnostics[r]??0)+1;};
  let sessionCount=0;
  if(needed.size){
    const sessions=await tx.productionShiftSession.findMany({where:{workOrderId:{in:[...needed.keys()]},startsAt:{gte:now,lt:horizon},endsAt:{lte:horizon},workOrder:{status:{in:['RELEASED','IN_PROGRESS']}}},select:{id:true,workOrderId:true,workDate:true,workShiftId:true,startsAt:true,endsAt:true},take:51,orderBy:[{startsAt:'asc'},{id:'asc'}]});
    bound(sessions.length,50,'بیش از ۵۰ جلسه برای پیشنهاد منابع؛ افق را کوتاه کنید.');sessionCount=sessions.length;
    const stepIds=[...new Set([...needed.values()].flatMap(k=>k.steps.map(s=>s.id)))];
    const qualifications=await tx.productionOperatorQualification.findMany({where:{enabled:true,routingStepId:{in:stepIds},machine:{status:'ACTIVE',managedAssignments:true},operator:{isActive:true,accessLevel:'ERP'}},select:{operatorUserId:true,machineId:true,routingStepId:true,machine:{select:{name:true,status:true,managedAssignments:true,workCenterCode:true}},operator:{select:{fullName:true,isActive:true,accessLevel:true,employeeProfile:{select:{employmentStatus:true}}}}},take:601});
    bound(qualifications.length,600,'شواهد صلاحیت برای پیشنهاد منابع بیش از سقف است.');
    const operators=[...new Set(qualifications.map(q=>q.operatorUserId))],machines=[...new Set(qualifications.map(q=>q.machineId))];
    bound(operators.length,80,'بیش از ۸۰ اپراتور برای پیشنهاد منابع.');
    if(qualifications.length&&sessions.length){
      const [memberships,segments,rateRows,operatorGrants,capacities]=await Promise.all([
        tx.employeeAssignment.findMany({where:{userId:{in:operators},status:'ACTIVE',startDate:{lte:horizon},OR:[{endDate:null},{endDate:{gte:now}}]},select:{userId:true,startDate:true,endDate:true},take:3001}),
        tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:{in:operators},status:'APPROVED'},startsAt:{lt:horizon},endsAt:{gt:now}},select:{schedule:{select:{employeeUserId:true}},workDate:true,workShiftId:true,startsAt:true,endsAt:true},take:3001}),
        tx.productionOperationStandard.findMany({where:{machineId:{in:machines},routingStepId:{in:stepIds},status:{in:['ACTIVE','RETIRED']},activatedAt:{lte:now}},select:{id:true,machineId:true,routingStepId:true,status:true,outputUnit:true,goodPerHour:true,version:true,activatedAt:true,createdByUserId:true,approvedByUserId:true},take:3001}),
        Promise.all(operators.map(async id=>({id,allowed:(await checkPermission({userId:id,permission:'production.work_order.view'},tx)).allowed}))),
        tx.productionOperatorCapacity.findMany({where:{operatorUserId:{in:operators}},select:{operatorUserId:true,maxMachines:true}}),
      ]);
      for(const rows of [memberships,segments,rateRows])bound(rows.length,3000,'شواهد منابع بیش از سقف است.');
      const rates:Rate[]=rateRows.map(r=>({id:r.id,machineId:r.machineId,stepId:r.routingStepId,status:r.status,unit:r.outputUnit,rate:r.goodPerHour.toString(),version:r.version,activated:r.activatedAt,creator:r.createdByUserId,approver:r.approvedByUserId}));
      const hrCache=new Map<string,Awaited<ReturnType<typeof productionHolidaySchedule>>>();
      const leaveCache=new Map<string,boolean>();
      let evaluations=0;
      for(const s of sessions){
        const k=needed.get(s.workOrderId);
        if(!k||s.startsAt<now||s.endsAt>horizon||!(s.startsAt<s.endsAt)||+s.endsAt-+s.startsAt>16*3600000){reject('INVALID_SESSION');continue;}
        for(const step of k.steps){
          if(slots.some(x=>x.sessionId===s.id&&x.stepId===step.id))continue;
          const qs=qualifications.filter(q=>q.routingStepId===step.id);
          if(!qs.length)reject('NO_QUALIFICATION');
          for(const q of qs){
            bound(++evaluations,1500,'تعداد ترکیب‌های منابع بیش از سقف است؛ افق را کوتاه کنید.');
            const machine=q.machine,operator=q.operator,op=q.operatorUserId;
            if(!machine||machine.status!=='ACTIVE'||!machine.managedAssignments||!step.workCenterCode||machine.workCenterCode!==step.workCenterCode){reject('MACHINE_UNAVAILABLE');continue;}
            const max=capacities.find(c=>c.operatorUserId===op)?.maxMachines??1;
            if(!operator||!operator.isActive||operator.accessLevel!=='ERP'||(operator.employeeProfile&&operator.employeeProfile.employmentStatus!=='ACTIVE')||!operatorGrants.some(g=>g.id===op&&g.allowed)||!memberships.some(m=>m.userId===op&&m.startDate<=s.startsAt&&(!m.endDate||m.endDate>=s.endsAt))||!Number.isInteger(max)||max<1||max>8){reject('OPERATOR_UNAVAILABLE');continue;}
            if(bookings.some(b=>(b.machineId===q.machineId||b.operatorId===op)&&b.start<s.endsAt&&s.startsAt<b.end)||assignmentCapacityConflict(capacity,{machineId:q.machineId,operatorId:op,start:s.startsAt,end:s.endsAt})){reject('BOOKED_RESOURCE');continue;}
            const rate=activeRate(rates,q.machineId,step.id,now);if(!rate){reject('NO_ACTIVE_RATE');continue;}
            const key=JSON.stringify([s.id,op]);
            if(!hrCache.has(key)){
              bound(hrCache.size+1,200,'تعداد بررسی‌های شیفت بیش از سقف است؛ افق را کوتاه کنید.');
              hrCache.set(key,await productionHolidaySchedule(tx,op,s));
              leaveCache.set(key,!!await tx.leaveRequest.findFirst({where:{employeeUserId:op,status:'APPROVED',startAt:{lt:s.endsAt},endAt:{gt:s.startsAt}},select:{id:true}}));
            }
            const holiday=hrCache.get(key);
            const own=holiday?holiday.segments:segments.filter(x=>x.schedule.employeeUserId===op&&+x.workDate===+s.workDate&&x.workShiftId===s.workShiftId&&x.startsAt<s.endsAt&&x.endsAt>s.startsAt);
            const windows=approvedWindows(own.map(x=>({start:x.startsAt,end:x.endsAt})),s.startsAt,s.endsAt);
            if(leaveCache.get(key)||!windows.length||!scheduleCovers(own,s.startsAt,s.endsAt,now)){reject('HR_WINDOW_MISSING');continue;}
            const id=`virtual:${s.id}:${step.id}:${q.machineId}:${op}`;
            candidates.push({orderId:k.orderId,orderNumber:k.orderNumber,due:k.due,sequence:step.sequence,stepId:step.id,step:step.name,sessionId:s.id,start:s.startsAt,end:s.endsAt,machineId:q.machineId,machine:machine.name,operatorId:op,operator:operator.fullName,slots:windows.map(w=>({id,orderId:k.orderId,stepId:step.id,machineId:q.machineId,machine:machine.name,operatorId:op,operator:operator.fullName,sessionId:s.id,start:w.start,end:w.end,rate:rate.rate,standardId:rate.id,version:rate.version}))});
          }
        }
      }
    }
  }
  const selected=selectResourceSuggestions(candidates,bookings,capacity,slots);
  const expanded=[...slots,...selected.flatMap(c=>c.slots)];bound(expanded.length,3000,'پنجره‌های پیشنهادی بیش از سقف است.');
  const after=planKits(kits,expanded,now,horizon,buffer,verified,capacity);
  const used=new Set(after.operations.map(o=>o.assignmentId));
  return {mode:'RESOURCE_SUGGESTION_ONLY' as const,sessionCount,candidateCount:candidates.length,diagnostics:Object.entries(diagnostics).map(([reason,count])=>({reason,count})),suggestions:selected.map(c=>({orderId:c.orderId,orderNumber:c.orderNumber,stepId:c.stepId,step:c.step,sessionId:c.sessionId,machineId:c.machineId,machine:c.machine,operatorId:c.operatorId,operator:c.operator,start:c.start.toISOString(),end:c.end.toISOString(),used:c.slots.some(s=>used.has(s.id))})),before,after,beforeOrders:summarizeApsOrders(orders,before.kits,verified),afterOrders:summarizeApsOrders(orders,after.kits,verified),beforeBlockers:resourceBlockers(before),afterBlockers:resourceBlockers(after)};
}
