import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { productionHolidaySchedule } from "./production-holiday-schedule";
import { DailyTargetError, exceptionalTargetSegments } from "./daily-target-policy";
import { DAILY_PERFORMANCE_PERMISSIONS, type parseDailyPerformanceQuery } from "./daily-performance-query";
import { evaluateDailyTarget, type DailyPerformanceEvidence } from "./daily-performance-policy";

import { loadImpactProofs } from "./upstream-impact-evidence";
import { approvedImpact } from "./upstream-impact-policy";
import { summarizeDailyPerformance, type SummaryRow } from "./daily-performance-summary";

const fail = (message:string,status=422):never => { throw new DailyTargetError(message,status); };
const dayString=(d:Date)=>d.toISOString().slice(0,10);
const assignmentsSelect={id:true,operatorUserId:true,machineId:true,routingStepId:true,sessionId:true,allocationMode:true,operator:{select:{fullName:true}},machine:{select:{name:true}},routingStep:{select:{operationName:true,outputUnit:true}},session:{select:{workDate:true,workShiftId:true,startsAt:true,endsAt:true}}} as const;
const targetSelect={id:true,assignmentId:true,revision:true,operatorUserId:true,machineId:true,routingStepId:true,sessionId:true,workShiftId:true,workDate:true,startsAt:true,endsAt:true,outputUnit:true,quantity:true,plannedMinutes:true,segments:true,createdAt:true,createdByUserId:true} as const;
const select={id:true,assignmentId:true,kitId:true,sequence:true,status:true,routingStepId:true,outputUnit:true,goodQuantity:true,rejectedQuantity:true,acceptedAt:true,submittedAt:true,verifiedAt:true,acceptedByUserId:true,submittedByUserId:true,verifiedByUserId:true,
  routingStep:{select:{sequence:true,operationName:true,routingVersionId:true,outputUnit:true,independentQcRequired:true,qualityPlan:{select:{required:true}}}},
  kit:{select:{status:true,workOrderId:true,workOrder:{select:{orderNumber:true,routingVersionId:true}}}},
  assignment:{select:{operatorUserId:true,machineId:true,routingStepId:true,operator:{select:{fullName:true}},machine:{select:{name:true}},session:{select:{startsAt:true,endsAt:true,workOrderId:true,supervisorUserId:true}},downtimes:{take:101,select:{startsAt:true,endsAt:true,status:true,reason:true,reportedByUserId:true,decidedByUserId:true,decidedAt:true}}}},
  scrapCases:{take:101,select:{id:true,sourceType:true,sourceId:true,handoffId:true,quantity:true,unit:true,status:true,cause:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true,revision:true}},
  qualityInspections:{take:2,orderBy:{revision:"desc" as const},select:{revision:true,released:true,method:true,proposedGood:true,proposedRejected:true,inspectorUserId:true,createdAt:true}},
  materialReports:{take:1,orderBy:{revision:"desc" as const},select:{status:true,reportedByUserId:true,reviewedByUserId:true,reviewedAt:true}},
} as const;

type Assignment=Prisma.ProductionMachineAssignmentGetPayload<{select:typeof assignmentsSelect}>;
type Target=Prisma.ProductionDailyTargetGetPayload<{select:typeof targetSelect}>;
async function evaluate(tx:Prisma.TransactionClient,a:Assignment,t:Target,now:Date){
  const s=a.session;
  const base={targetId:t.id,assignmentId:t.assignmentId,revision:t.revision,outputUnit:t.outputUnit};
  const blocked=(reason:string)=>({...base,status:"REVIEW_REQUIRED" as const,reason,plannedMinutes:null,paidPresenceMinutes:null,restMinutes:null,presentMinutes:null,excludedMinutes:null,effectiveMinutes:null,adjustedTarget:null,good:null,operatorScrap:null,externalScrap:null,attainment:null,operatorScrapShare:null});
  if (+s.endsAt>+now) return blocked("SHIFT_NOT_FINISHED");
  if (!a.routingStep||!a.routingStep.outputUnit||!a.routingStepId||a.id!==t.assignmentId||a.operatorUserId!==t.operatorUserId||a.machineId!==t.machineId||a.routingStepId!==t.routingStepId||a.sessionId!==t.sessionId||s.workShiftId!==t.workShiftId||+s.workDate!==+t.workDate||+s.startsAt!==+t.startsAt||+s.endsAt!==+t.endsAt||a.routingStep.outputUnit!==t.outputUnit) return blocked("TARGET_MISMATCH");
  const holiday=await productionHolidaySchedule(tx,a.operatorUserId,s);
  if(holiday && !holiday.exceptionalShiftId)return blocked("HR_SCHEDULE_CHANGED");
  const [segments,attendance,outputs,otherAssignments,intervals,downtimes]=await Promise.all([
    holiday ? Promise.resolve(exceptionalTargetSegments(holiday)) : tx.employeeShiftScheduleSegment.findMany({where:{schedule:{employeeUserId:a.operatorUserId,status:"APPROVED"},workDate:s.workDate,workShiftId:s.workShiftId,startsAt:{lt:s.endsAt},endsAt:{gt:s.startsAt}},select:{id:true,scheduleId:true,requiredMinutes:true,startsAt:true,endsAt:true},take:101}),
    tx.attendanceRecord.findMany({where:{employeeAssignment:{userId:a.operatorUserId},workDate:s.workDate},select:{workDate:true,timeZone:true,exceptionalShiftId:true,status:true,approvedByUserId:true,approvedAt:true,requiredMinutes:true,workedMinutes:true,breakMinutes:true,firstCheckInAt:true,lastCheckOutAt:true,events:{take:201,select:{eventType:true,occurredAt:true}},adjustments:{take:201,select:{status:true}}},take:11}),
    tx.productionStationHandoff.findMany({where:{assignmentId:a.id},select,take:301}),
    tx.productionMachineAssignment.findMany({where:{operatorUserId:a.operatorUserId,id:{not:a.id},session:{startsAt:{lt:s.endsAt},endsAt:{gt:s.startsAt}}},select:{id:true,operatorUserId:true,session:{select:{startsAt:true,endsAt:true}}},take:501}),
    tx.productionStationHandoff.findMany({where:{assignment:{OR:[{operatorUserId:a.operatorUserId},{machineId:a.machineId}]},acceptedAt:{lt:s.endsAt},OR:[{submittedAt:null},{submittedAt:{gt:s.startsAt}}]},select:{id:true,acceptedAt:true,submittedAt:true,assignment:{select:{machineId:true,operatorUserId:true}}},take:3001}),
    tx.productionMachineDowntime.findMany({where:{assignmentId:a.id},select:{id:true,startsAt:true,endsAt:true,status:true,reason:true,reportedByUserId:true,decidedByUserId:true,decidedAt:true},take:101}),
  ]);
  if(segments.length>100||attendance.length>10||outputs.length>300||otherAssignments.length>500||intervals.length>3000||downtimes.length>100||attendance.some(r=>r.events.length>200||r.adjustments.length>200)||outputs.some(r=>r.scrapCases.length>100||r.assignment.downtimes.length>100))return blocked("EVIDENCE_LIMIT");
  if(attendance.some(r=>r.timeZone!=="Asia/Tehran"||(r.exceptionalShiftId??null)!==(holiday?.exceptionalShiftId??null)))return blocked("ATTENDANCE_UNRESOLVED");
  // All earlier stages for the selected packs, not merely stages belonging to the selected operator.
  const kits=[...new Set(outputs.map(h=>h.kitId))];
  const upstream=kits.length?await tx.productionStationHandoff.findMany({where:{kitId:{in:kits}},select:{id:true,kitId:true,sequence:true,status:true,rejectedQuantity:true,outputUnit:true},take:3001}):[];
  if(upstream.length>3000)return blocked("EVIDENCE_LIMIT");
  // Only positive upstream scrap triggers the additional bounded proof lookup; existing clean-chain behavior is unchanged.
  const impactEntries=upstream.some(p=>p.rejectedQuantity!==null&&Number(p.rejectedQuantity.toString())>0&&outputs.some(h=>h.kitId===p.kitId&&h.sequence>p.sequence))?await loadImpactProofs(tx,a.id,now):[];
  const resolutions=new Map(impactEntries.map(e=>[e.proof.handoffId,approvedImpact(e.proof,e.record,now)]));
  const evidence:DailyPerformanceEvidence={
    target:{...t,workDate:dayString(t.workDate),quantity:t.quantity.toString()},
    assignment:{assignmentId:a.id,operatorUserId:a.operatorUserId,machineId:a.machineId,routingStepId:a.routingStepId,sessionId:a.sessionId,workShiftId:s.workShiftId,workDate:dayString(s.workDate),outputUnit:a.routingStep.outputUnit,startsAt:s.startsAt,endsAt:s.endsAt,allocationMode:a.allocationMode},
    approvedSegments:segments,
    attendance:attendance.map(r=>({operatorUserId:a.operatorUserId,workDate:dayString(r.workDate),status:r.status,approvedByUserId:r.approvedByUserId,approvedAt:r.approvedAt,requiredMinutes:r.requiredMinutes,workedMinutes:r.workedMinutes,breakMinutes:r.breakMinutes,firstCheckInAt:r.firstCheckInAt,lastCheckOutAt:r.lastCheckOutAt,events:r.events.map(e=>({type:e.eventType,occurredAt:e.occurredAt})),adjustments:r.adjustments})),
    otherAssignments:otherAssignments.map(r=>({assignmentId:r.id,operatorUserId:r.operatorUserId,...r.session})),
    intervals:intervals.map(r=>({id:r.id,acceptedAt:r.acceptedAt,submittedAt:r.submittedAt,machineId:r.assignment.machineId,operatorId:r.assignment.operatorUserId})),
    downtimes,
    outputs:outputs.map(h=>{const a=h.assignment,r=h.routingStep,k=h.kit,report=h.materialReports[0];return {id:h.id,assignmentId:h.assignmentId,kitId:h.kitId,sequence:h.sequence,status:h.status,routingStepId:h.routingStepId,outputUnit:h.outputUnit,routeUnit:r.outputUnit,operatorId:a.operatorUserId,operatorName:a.operator.fullName,machineId:a.machineId,machineName:a.machine.name,operation:r.operationName,orderNumber:k.workOrder.orderNumber,acceptedAt:h.acceptedAt,submittedAt:h.submittedAt,verifiedAt:h.verifiedAt,acceptedBy:h.acceptedByUserId,submittedBy:h.submittedByUserId,verifiedBy:h.verifiedByUserId,sessionStart:a.session.startsAt,sessionEnd:a.session.endsAt,matchesOrderAndRoute:h.verifiedByUserId===a.session.supervisorUserId&&k.status==="ACCEPTED"&&a.session.workOrderId===k.workOrderId&&r.routingVersionId===k.workOrder.routingVersionId&&r.sequence===h.sequence&&a.routingStepId===h.routingStepId,good:h.goodQuantity?.toString()??null,rejected:h.rejectedQuantity?.toString()??null,downtimes:a.downtimes,qualityRequired:r.independentQcRequired||!!r.qualityPlan?.required,inspections:h.qualityInspections.map(q=>({...q,proposedGood:q.proposedGood.toString(),proposedRejected:q.proposedRejected.toString()})),materialSigned:!!report&&report.status==="VERIFIED"&&report.reportedByUserId===a.operatorUserId&&report.reviewedByUserId===a.session.supervisorUserId&&report.reviewedByUserId!==report.reportedByUserId&&!!report.reviewedAt&&!!h.submittedAt&&+report.reviewedAt>=+h.submittedAt&&+report.reviewedAt<=+now,upstreamResolution:resolutions.get(h.id)??null,scrapCases:h.scrapCases.map(c=>({...c,quantity:c.quantity.toString()})),upstream:upstream.filter(p=>p.kitId===h.kitId&&p.sequence<h.sequence).map(p=>({id:p.id,kitId:p.kitId,sequence:p.sequence,status:p.status,rejected:p.rejectedQuantity?.toString()??null,outputUnit:p.outputUnit}))};}),
  };
  return evaluateDailyTarget(evidence,now);
}
export async function readDailyPerformance(actor:string,query:ReturnType<typeof parseDailyPerformanceQuery>){
  return prisma.$transaction(async tx=>{
    const grants=await Promise.all(DAILY_PERFORMANCE_PERMISSIONS.map(permission=>checkPermission({userId:actor,permission},tx)));
    if(grants.some(g=>!g.allowed||!g.scopes.includes("ALL")))return fail("مجوز سراسری مشاهده هدف و راندمان تولید لازم است.",403);
    const now=new Date();
    const assignments=await tx.productionMachineAssignment.findMany({where:{session:{workDate:query.day},allocationMode:{not:"LEGACY"}},select:assignmentsSelect,orderBy:[{session:{startsAt:"asc"}},{id:"asc"}],take:501});
    if(assignments.length>500)return fail("تعداد تخصیص‌های روز بیش از سقف گزارش است.");
    const rows=assignments.map(a=>({assignmentId:a.id,operatorName:a.operator.fullName,machineName:a.machine.name,operationName:a.routingStep?.operationName??"نامشخص",startsAt:a.session.startsAt.toISOString(),endsAt:a.session.endsAt.toISOString()}));
    const a=query.assignment?assignments.find(a=>a.id===query.assignment):null;
    if(query.assignment&&!a)return fail("تخصیص در این روز پیدا نشد.",404);
    if(!a)return {rows,detail:null};
    if(query.summary){
      // The operator comes from the selected server-side assignment; include legacy rows so they cannot silently disappear from a daily total.
      const all=await tx.productionMachineAssignment.findMany({where:{operatorUserId:a.operatorUserId,session:{workDate:query.day}},select:assignmentsSelect,orderBy:[{session:{startsAt:"asc"}},{id:"asc"}],take:51});
      if(!all.length||all.length>50)return fail("تعداد تخصیص‌های اپراتور بیش از سقف گزارش یا نامعتبر است.");
      if(!all.some(x=>x.id===a.id)||all.some(x=>x.operatorUserId!==a.operatorUserId||+x.session.workDate!==+query.day))return fail("شواهد تجمیع نامعتبر است.");
      const evidence:SummaryRow[]=[];
      for(const x of all){
        const t=x.allocationMode==="LEGACY"?null:await tx.productionDailyTarget.findFirst({where:{assignmentId:x.id},orderBy:{revision:"desc"},select:targetSelect});
        evidence.push({assignmentId:x.id,routingStepId:x.routingStepId,operationName:x.routingStep?.operationName??"نامشخص",startsAt:x.session.startsAt,endsAt:x.session.endsAt,targetQuantity:t?.quantity.toString()??null,result:t?await evaluate(tx,x,t,now):null});
      }
      return {rows,detail:null,summary:{operatorName:a.operator.fullName,result:summarizeDailyPerformance(evidence)}};
    }
    const t=await tx.productionDailyTarget.findFirst({where:{assignmentId:a.id},orderBy:{revision:"desc"},select:targetSelect});
    const detail=t?{targetQuantity:t.quantity.toString(),result:await evaluate(tx,a,t,now)}:null;
    return {rows,detail};
  },{isolationLevel:"RepeatableRead",timeout:20000});
}
