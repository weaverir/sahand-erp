import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { productionHolidaySchedule } from "./production-holiday-schedule";
import { assessCandidate, scheduleCovers } from "./assignment-planning-policy";
import { activeRate, approvedWindows, ApsError, APS_VIEW, planKits, type Kit, type Rate, type Slot, type parseApsQuery } from "./aps-policy";

import { verifyPreparedMaterials } from "./aps-material-policy";
import { KIT_REFERENCE_TYPE } from "../warehouse/material-kit-policy";
import { activeCapacity, activeCapacityQuery } from "./aps-capacity-policy";
import { summarizeApsOrders } from "./aps-order-policy";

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
export async function readApsInTransaction(tx:Prisma.TransactionClient,actor:string,query:ReturnType<typeof parseApsQuery>){
    const {now,horizon,buffer}=query;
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
    const diagnostics:Record<string,number>={};
    const reject=(reason:string)=>{diagnostics[reason]=(diagnostics[reason]??0)+1;};
    if(candidates.length){
      const [qualifications,capacities,memberships,segments,rateRows,operatorGrants]=await Promise.all([
        tx.productionOperatorQualification.findMany({where:{enabled:true,operatorUserId:{in:operators},machineId:{in:machines},routingStepId:{in:steps}},select:{operatorUserId:true,machineId:true,routingStepId:true},take:EVIDENCE_LIMIT+1}),
        tx.productionOperatorCapacity.findMany({where:{operatorUserId:{in:operators}},select:{operatorUserId:true,maxMachines:true}}),
        tx.employeeAssignment.findMany({where:{userId:{in:operators},status:"ACTIVE",startDate:{lte:horizon},OR:[{endDate:null},{endDate:{gte:now}}]},select:{userId:true,startDate:true,endDate:true},take:EVIDENCE_LIMIT+1}),
        tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:{in:operators},status:"APPROVED"},startsAt:{lt:horizon},endsAt:{gt:now}},select:{schedule:{select:{employeeUserId:true}},workDate:true,workShiftId:true,startsAt:true,endsAt:true},take:EVIDENCE_LIMIT+1}),
        tx.productionOperationStandard.findMany({where:{machineId:{in:machines},routingStepId:{in:steps},status:{in:["ACTIVE","RETIRED"]},activatedAt:{lte:now}},select:{id:true,machineId:true,routingStepId:true,status:true,outputUnit:true,goodPerHour:true,version:true,activatedAt:true,createdByUserId:true,approvedByUserId:true},take:EVIDENCE_LIMIT+1}),
        Promise.all(operators.map(async id=>({id,allowed:(await checkPermission({userId:id,permission:"production.work_order.view"},tx)).allowed}))),
      ]);
      for(const r of [qualifications,memberships,segments,rateRows])bound(r.length,EVIDENCE_LIMIT,"شواهد صلاحیت، شیفت یا استاندارد بیش از سقف است.");
      const rates:Rate[]=rateRows.map(r=>({id:r.id,machineId:r.machineId,stepId:r.routingStepId,status:r.status,unit:r.outputUnit,rate:r.goodPerHour.toString(),version:r.version,activated:r.activatedAt,creator:r.createdByUserId,approver:r.approvedByUserId}));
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
    const capacity=activeCapacity(await tx.productionApsBaseline.findMany(activeCapacityQuery));
    const result=planKits(kits,slots,now,horizon,buffer,verified,capacity);
    const orderCoverage=orderInputs===undefined?undefined:summarizeApsOrders(orderInputs,result.kits,verified);
    return {...result,...(orderCoverage===undefined?{}:{orderCoverage}),...(verified===undefined?{}:{verifiedPreparedCount:verified.size}),asOf:now.toISOString(),horizon:horizon.toISOString(),days:query.days,buffer,activeBaselineCount:capacity.orderIds.size,bookingCount:bookings.length,candidateCount:candidates.length,slotCount:slots.length,diagnostics:Object.entries(diagnostics).map(([reason,count])=>({reason,count})),mode:"READ_ONLY_SCENARIO" as const};
}
