import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { OvertimeError, requireReviewer, type OvertimeActor } from "./scheduled-overtime-service";
import { previewMonthlyWorkFromDatabase } from "./monthly-work-db";
import { monthlyEmploymentScope } from "./monthly-employment-scope";
import { getJalaliMonthBounds } from "./jalali-monthly-period";
import { buildReviewSnapshot, reviewPayloadKey } from "./monthly-review-snapshot";
import { candidateBlockerLabels } from "./monthly-final-candidate-view";

type Scope={periodId:string;employeeUserId:string};
const id=/^[a-zA-Z0-9_-]{1,128}$/;
export function parseReviewScope(raw:Record<string,unknown>):Scope {
  if(typeof raw.periodId!=="string"||!id.test(raw.periodId)||typeof raw.employeeUserId!=="string"||!id.test(raw.employeeUserId))throw new OvertimeError("شناسه نامعتبر است.",400);
  return {periodId:raw.periodId,employeeUserId:raw.employeeUserId};
}
export function parseReviewInput(raw:unknown){
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).sort().join(",")!=="employeeUserId,evidenceKey,periodId,revision")throw new OvertimeError("درخواست نامعتبر است.",400);
  const v=raw as Record<string,unknown>;
  if(typeof v.revision!=="number"||!Number.isSafeInteger(v.revision)||v.revision<1||typeof v.evidenceKey!=="string"||! /^[a-f0-9]{64}$/.test(v.evidenceKey))throw new OvertimeError("نسخه یا شواهد نامعتبر است.",400);
  return {...parseReviewScope(v),revision:v.revision,evidenceKey:v.evidenceKey};
}
export async function readReviewBasis(tx:Prisma.TransactionClient,scope:Scope,now:Date){
  const period=await tx.attendanceMonthlyPeriod.findUnique({where:{id:scope.periodId},select:{id:true,status:true,revision:true,startsAt:true,endsAt:true,jalaliYear:true,jalaliMonth:true}});
  const employee=await tx.employeeProfile.findUnique({where:{userId:scope.employeeUserId},select:{hireDate:true,terminationDate:true}});
  if(!period||!employee)throw new OvertimeError("دوره یا کارمند یافت نشد.",404);
  if(!["OPEN","REOPENED"].includes(period.status)||now<period.endsAt)throw new OvertimeError("فقط دوره باز و پایان‌یافته قابل ثبت نسخه بازبینی است.");
  const bounds=getJalaliMonthBounds(period.jalaliYear,period.jalaliMonth);
  if(+bounds.startsAt!==+period.startsAt||+bounds.endsAt!==+period.endsAt)throw new OvertimeError("مرز دوره معتبر نیست.");
  const first=new Date(+period.startsAt+210*60000),last=new Date(+period.endsAt+210*60000-86400000);
  let employment:ReturnType<typeof monthlyEmploymentScope>;
  try { employment=monthlyEmploymentScope(employee,first.toISOString().slice(0,10),last.toISOString().slice(0,10)); }
  catch { throw new OvertimeError("تاریخ استخدام یا خاتمه همکاری معتبر نیست."); }
  if(!employment.intersectsPeriod)throw new OvertimeError("کارمند در این دوره مشمول کارکرد نیست.");
  const pending=await tx.leaveRequest.findFirst({where:{employeeUserId:scope.employeeUserId,status:{in:["PENDING","PARTIALLY_APPROVED"]},startAt:{lt:period.endsAt},endAt:{gt:new Date(+period.startsAt-86400000)}},select:{id:true}});
  if(pending)throw new OvertimeError("مرخصی بلاتکلیف وجود دارد.");
  const preview=await previewMonthlyWorkFromDatabase(scope.periodId,scope.employeeUserId,tx,now);
  if ("finalCandidate" in preview && preview.finalCandidate?.blockers.length) {
    throw new OvertimeError(preview.finalCandidate.blockers.map(code=>candidateBlockerLabels[code]??"شواهد نیازمند بررسی است.").join("؛ "));
  }
  if(employment.boundary&&(!("reviewExactEvidence" in preview)||!preview.reviewExactEvidence||!("employment" in preview.reviewExactEvidence)||JSON.stringify(preview.reviewExactEvidence.employment)!==JSON.stringify(employment.evidence)))throw new OvertimeError("شواهد محدوده استخدام با دوره همخوان نیست.");
  try{return {period,...buildReviewSnapshot(preview,{periodId:scope.periodId,employeeUserId:scope.employeeUserId,periodRevision:period.revision,firstDate:first.toISOString().slice(0,10),lastDate:last.toISOString().slice(0,10)})};}
  catch(e){
    if(e instanceof Error && e.message==="Unapproved attendance")throw new OvertimeError("حداقل یک رکورد تردد فاقد تأیید معتبر منابع انسانی است.");
    throw new OvertimeError("شواهد کارکرد کامل یا تأییدشده نیست؛ مغایرت‌ها را بررسی کنید.");
  }
}
export async function readReviewSnapshot(actor:OvertimeActor,scope:Scope){
  return prisma.$transaction(async tx=>{const now=new Date();await requireReviewer(tx,actor,scope,now);const b=await readReviewBasis(tx,scope,now);
    return {scope,reviewOnly:true,payrollIntegrated:false,revision:b.period.revision,evidenceKey:b.evidenceKey,calculatedAt:b.calculatedAt,metrics:b.metrics};
  },{isolationLevel:"RepeatableRead",timeout:30000});
}
export async function saveReviewSnapshot(actor:OvertimeActor,input:ReturnType<typeof parseReviewInput>){
  return prisma.$transaction(async tx=>{const now=new Date();await requireReviewer(tx,actor,input,now);
    const user=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "User" WHERE id=${input.employeeUserId} FOR UPDATE`;
    if(user.length!==1)throw new OvertimeError("کارمند یافت نشد.",404);
    const period=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id=${input.periodId} FOR UPDATE`;
    if(period.length!==1)throw new OvertimeError("دوره یافت نشد.",404);
    const b=await readReviewBasis(tx,input,now);
    if(b.period.revision!==input.revision||b.evidenceKey!==input.evidenceKey)throw new OvertimeError("کارکرد تغییر کرده است؛ نسخه را دوباره بررسی کنید.");
    return persistReviewBasis(tx,actor,b);
  },{isolationLevel:"Serializable",timeout:30000});
}

/** Called only inside an authorized, locked write transaction with freshly rebuilt basis. */
export async function persistReviewBasis(tx:Prisma.TransactionClient,actor:OvertimeActor,b:Awaited<ReturnType<typeof readReviewBasis>>){
  const scope={periodId:b.payload.periodId,employeeUserId:b.payload.employeeUserId,periodRevision:b.period.revision,evidenceKey:b.evidenceKey};
  if(actor.userId===scope.employeeUserId)throw new OvertimeError("تأیید کارکرد شخصی مجاز نیست.",403);
  const existing=await tx.monthlyWorkReviewSnapshot.findFirst({where:scope,select:{id:true,calculatedAt:true,payload:true,reviewerUserId:true}});
  if(existing){
    if(existing.reviewerUserId===scope.employeeUserId||reviewPayloadKey(existing.payload)!==scope.evidenceKey)throw new OvertimeError("نسخه ذخیره‌شده معتبر نیست؛ نیازمند بررسی است.");
    return {scope,reviewOnly:true as const,payrollIntegrated:false as const,id:existing.id,calculatedAt:existing.calculatedAt};
  }
  const saved=await tx.monthlyWorkReviewSnapshot.create({data:{...scope,reviewerUserId:actor.userId,payload:JSON.parse(JSON.stringify(b.payload)) as Prisma.InputJsonObject,calculatedAt:new Date(b.calculatedAt)},select:{id:true,calculatedAt:true}});
  await tx.auditLog.create({data:{actorUserId:actor.userId,action:"MONTHLY_WORK_REVIEW_SNAPSHOT_SAVED",entityType:"MonthlyWorkReviewSnapshot",entityId:saved.id,details:scope}});
  return {scope,reviewOnly:true as const,payrollIntegrated:false as const,...saved};
}
