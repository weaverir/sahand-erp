import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { OvertimeError, parseOvertimeScope, requireReviewer, type OvertimeActor, type OvertimeScope } from "./scheduled-overtime-service";
import { previewMonthlyWorkFromDatabase } from "./monthly-work-db";
import { validateSpecialOvertimeSelection } from "./special-overtime-evidence";
import { parseSelectedIntervals } from "./special-overtime-decision-policy";
import { evaluateHrAttendanceEditWindow } from "./attendance-hr-edit-window";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

type Scope=OvertimeScope & {recordId:string;civilDate:string};
const id=/^[a-zA-Z0-9_-]{1,128}$/;
function parseScope(v:Record<string,unknown>):Scope{
  const scope=parseOvertimeScope(v);
  if(typeof v.recordId!=="string"||!id.test(v.recordId)||typeof v.civilDate!=="string")throw new OvertimeError("شناسه یا تاریخ نامعتبر است.",400);
  parseOvertimeScope({...v,workDate:v.civilDate});
  return {...scope,recordId:v.recordId,civilDate:v.civilDate};
}
export function parseSpecialScope(v:Record<string,unknown>){return parseScope(v);}
export function parseSpecialInput(v:unknown){
  if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).sort().join(",")!=="civilDate,employeeUserId,evidenceKey,periodId,previousDecisionId,reason,recordId,revision,selection,workDate")throw new OvertimeError("درخواست نامعتبر است.",400);
  const b=v as Record<string,unknown>;const {revision,evidenceKey,reason,previousDecisionId}=b;
  if(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<1||revision>=2147483647||typeof evidenceKey!=="string"||! /^[a-f0-9]{64}$/.test(evidenceKey)||typeof reason!=="string"||reason.trim().length<5||reason.length>2000||(previousDecisionId!==null&&(typeof previousDecisionId!=="string"||!id.test(previousDecisionId))))throw new OvertimeError("مقادیر تصمیم نامعتبر است.",400);
  try{return {...parseScope(b),revision,evidenceKey,reason:reason.trim(),previousDecisionId,selection:parseSelectedIntervals(b.selection)};}catch{throw new OvertimeError("بازه انتخابی نامعتبر است.",400);}
}
async function basis(tx:Prisma.TransactionClient,scope:Scope,now:Date){
  const period=await tx.attendanceMonthlyPeriod.findUnique({where:{id:scope.periodId},select:{id:true,status:true,revision:true,startsAt:true,endsAt:true}});
  const employee=await tx.employeeProfile.findUnique({where:{userId:scope.employeeUserId},select:{hireDate:true,terminationDate:true}});
  if(!period||!employee)throw new OvertimeError("دوره یا کارمند یافت نشد.",404);
  const workDate=new Date(`${scope.workDate}T00:00:00Z`),civilDate=new Date(`${scope.civilDate}T00:00:00Z`);
  for(const d of [workDate,civilDate])if(d<employee.hireDate||(employee.terminationDate&&d>employee.terminationDate))throw new OvertimeError("تاریخ خارج از سابقه استخدام است.");
  const civilBounds=getTehranWorkDateBounds(civilDate),originBounds=getTehranWorkDateBounds(workDate);
  if(civilBounds.startsAt<period.startsAt||civilBounds.endsAt>period.endsAt)throw new OvertimeError("تاریخ واقعی خارج از دوره است.");
  let originPeriod: {id:string;status:string;revision:number}|null=null;
  if(originBounds.startsAt<period.startsAt){
    const origins=await tx.attendanceMonthlyPeriod.findMany({where:{endsAt:period.startsAt,startsAt:{lte:originBounds.startsAt}},select:{id:true,status:true,revision:true}});
    if(origins.length!==1||originBounds.endsAt>period.startsAt)throw new OvertimeError("دوره مبدأ انتقال معتبر یا موجود نیست.");
    originPeriod=origins[0];
  }else if(originBounds.endsAt>period.endsAt)throw new OvertimeError("تاریخ مبدأ خارج از دوره است.");
  const preview=await previewMonthlyWorkFromDatabase(scope.periodId,scope.employeeUserId,tx,now);
  const row="specialOvertimeDecisionPreview" in preview?preview.specialOvertimeDecisionPreview?.rows.find(r=>r.recordId===scope.recordId&&r.civilDate===scope.civilDate&&r.workDate===scope.workDate):undefined;
  if(!row)throw new OvertimeError("شواهد ساعات ویژه یافت نشد.",404);
  const canDecide=(!originPeriod||["OPEN","REOPENED","PENDING_REVIEW"].includes(originPeriod.status))&&!!row.evidence&&(row.evidence.candidateMilliseconds>0 || (row.evidence.candidateMilliseconds===0 && row.state==="STALE" && !!row.decision))&&row.state!=="RECORDED"&&(!row.decision||(row.decision.evidenceKey!==row.evidence.evidenceKey&&row.decision.periodRevision<period.revision))&&["OPEN","REOPENED","PENDING_REVIEW"].includes(period.status)&&evaluateHrAttendanceEditWindow({workDate,now}).allowed&&evaluateHrAttendanceEditWindow({workDate:civilDate,now}).allowed;
  return {period,originPeriod,workDate,civilDate,row,canDecide};
}
export async function readSpecialOvertime(actor:OvertimeActor,scope:Scope){
  return prisma.$transaction(async tx=>{const now=new Date();await requireReviewer(tx,actor,scope,now);const b=await basis(tx,scope,now);return {previewOnly:true,scope,revision:b.period.revision,periodStatus:b.period.status,row:b.row,canDecide:b.canDecide};},{isolationLevel:"RepeatableRead",timeout:30000});
}
export async function saveSpecialOvertime(actor:OvertimeActor,input:ReturnType<typeof parseSpecialInput>){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireReviewer(tx,actor,input,now);
    const users=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "User" WHERE id=${input.employeeUserId} FOR UPDATE`;
    if(users.length!==1)throw new OvertimeError("کارمند یافت نشد.",404);
    const records=await tx.$queryRaw<Array<{id:string}>>`SELECT r.id FROM "AttendanceRecord" r JOIN "EmployeeAssignment" a ON a.id=r."employeeAssignmentId" WHERE r.id=${input.recordId} AND a."userId"=${input.employeeUserId} FOR UPDATE OF r`;
    if(records.length!==1)throw new OvertimeError("رکورد متعلق به کارمند نیست.",404);
    const originStart=getTehranWorkDateBounds(new Date(`${input.workDate}T00:00:00Z`)).startsAt;
    const target=await tx.attendanceMonthlyPeriod.findUnique({where:{id:input.periodId},select:{startsAt:true}});
    if(!target)throw new OvertimeError("دوره یافت نشد.",404);
    const carry=originStart<target.startsAt;
    const periods=carry?await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id=${input.periodId} OR ("endsAt"=(${target.startsAt.toISOString()}::timestamptz AT TIME ZONE 'UTC') AND "startsAt"<=(${originStart.toISOString()}::timestamptz AT TIME ZONE 'UTC')) ORDER BY "startsAt",id FOR UPDATE`:await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id=${input.periodId} FOR UPDATE`;
    if(periods.length!==(carry?2:1))throw new OvertimeError("دوره یافت نشد.",404);
    const b=await basis(tx,input,now);
    if(!periods.some(p=>p.id===b.period.id)||(b.originPeriod&&!periods.some(p=>p.id===b.originPeriod!.id))||carry!==Boolean(b.originPeriod)||!b.canDecide||!b.row.evidence||b.period.revision!==input.revision||(b.row.decision?.id??null)!==input.previousDecisionId)throw new OvertimeError("دوره یا شواهد تغییر کرده است؛ تازه‌سازی کنید.");
    const e=b.row.evidence;
    let selected;
    try{selected=validateSpecialOvertimeSelection(e,input.evidenceKey,input.selection);if(selected.selectedIntervals.length>100||e.candidateMilliseconds>2147483647)throw Error("Capacity");}catch{throw new OvertimeError("انتخاب خارج از شواهد معتبر است.");}
    const saved=await tx.specialOvertimeDecision.create({data:{periodId:input.periodId,employeeUserId:input.employeeUserId,recordId:input.recordId,workDate:b.workDate,civilDate:b.civilDate,reviewerUserId:actor.userId,periodRevision:input.revision,evidenceKey:e.evidenceKey,dayKind:e.dayKind,selectedIntervals:selected.selectedIntervals,candidateMilliseconds:e.candidateMilliseconds,selectedMilliseconds:selected.selectedMilliseconds,selectedNetMilliseconds:selected.selectedNetMilliseconds,selectedNightNetMilliseconds:selected.selectedNightNetMilliseconds,reason:input.reason,decidedAt:now}});
    const update=await tx.attendanceMonthlyPeriod.updateMany({where:{id:input.periodId,status:b.period.status,revision:input.revision},data:{revision:{increment:1},calculatedAt:null,...(b.period.status==="PENDING_REVIEW"?{status:"REOPENED" as const}:{})}});
    if(update.count!==1)throw new OvertimeError("دوره تغییر کرده است.");
    if(b.originPeriod){const originUpdate=await tx.attendanceMonthlyPeriod.updateMany({where:{id:b.originPeriod.id,status:b.originPeriod.status as "OPEN"|"REOPENED"|"PENDING_REVIEW",revision:b.originPeriod.revision},data:{revision:{increment:1},calculatedAt:null,...(b.originPeriod.status==="PENDING_REVIEW"?{status:"REOPENED" as const}:{})}});if(originUpdate.count!==1)throw new OvertimeError("دوره مبدأ تغییر کرده است.");}
    await tx.auditLog.create({data:{actorUserId:actor.userId,action:"SPECIAL_OVERTIME_DECIDED",entityType:"SpecialOvertimeDecision",entityId:saved.id,details:{originPeriodId:b.originPeriod?.id??null,previousDecisionId:input.previousDecisionId,evidenceKey:e.evidenceKey,periodRevision:input.revision,...selected,reason:input.reason}}});
    return {decision:saved,revision:input.revision+1,payrollIntegrated:false};
  },{isolationLevel:"Serializable",timeout:30000});
}
