import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { OvertimeError, requireHrReviewer, type OvertimeActor } from "./scheduled-overtime-service";
import { readReviewBasis, persistReviewBasis } from "./monthly-review-snapshot-service";
import { reviewPayloadKey } from "./monthly-review-snapshot";
import { getJalaliMonthBounds } from "./jalali-monthly-period";
import { REVIEW_BATCH_SIZE, type ReviewBatchInput, type ReviewBatchPage, type ReviewBatchRow, type PeriodReviewReadiness } from "./monthly-review-batch-contract";

async function getPeriod(tx:Prisma.TransactionClient,periodId:string){
  const p=await tx.attendanceMonthlyPeriod.findUnique({where:{id:periodId},select:{id:true,revision:true,status:true,startsAt:true,endsAt:true,jalaliYear:true,jalaliMonth:true}});
  if(!p)throw new OvertimeError("دوره یافت نشد.",404);
  const b=getJalaliMonthBounds(p.jalaliYear,p.jalaliMonth);
  if(+b.startsAt!==+p.startsAt||+b.endsAt!==+p.endsAt)throw new OvertimeError("مرز دوره معتبر نیست.");
  return p;
}
async function classifyReviewEmployee(tx:Prisma.TransactionClient,actor:OvertimeActor,periodId:string,revision:number,now:Date,employee:{userId:string;personnelCode:string|null;user:{fullName:string}}):Promise<ReviewBatchRow>{
  const base={employeeUserId:employee.userId,fullName:employee.user.fullName,personnelCode:employee.personnelCode};
  try{
    const b=await readReviewBasis(tx,{periodId,employeeUserId:employee.userId},now);
    const current=await tx.monthlyWorkReviewSnapshot.findFirst({where:{periodId,employeeUserId:employee.userId,periodRevision:revision,evidenceKey:b.evidenceKey},select:{id:true,payload:true,reviewerUserId:true}});
    if(current){
      if(current.reviewerUserId===employee.userId||reviewPayloadKey(current.payload)!==b.evidenceKey)throw new OvertimeError("نسخه ذخیره‌شده معتبر نیست.");
      return {...base,state:"SAVED",message:null,evidenceKey:b.evidenceKey,metrics:b.metrics,snapshotId:current.id};
    }
    if(employee.userId===actor.userId){return {...base,state:"SELF_REVIEW",message:"ثبت کارکرد شخصی توسط مدیر منابع انسانی دیگر انجام شود.",evidenceKey:null,metrics:null,snapshotId:null};}
    const prior=await tx.monthlyWorkReviewSnapshot.findFirst({where:{periodId,employeeUserId:employee.userId},orderBy:[{periodRevision:"desc"},{calculatedAt:"desc"},{id:"asc"}],select:{id:true}});
    return {...base,state:prior?"STALE":"READY",message:prior?"نسخه تاریخی با شواهد فعلی منطبق نیست.":null,evidenceKey:b.evidenceKey,metrics:b.metrics,snapshotId:prior?.id??null};
  }catch(e){if(!(e instanceof OvertimeError))throw e;return {...base,state:"BLOCKED",message:e.message,evidenceKey:null,metrics:null,snapshotId:null};}
}
export async function readReviewBatch(actor:OvertimeActor,periodId:string,page:number){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireHrReviewer(tx,actor,now);
    const p=await getPeriod(tx,periodId);
    // EmployeeProfile employment dates are civil dates, not UTC instants.
    const first=new Date(+p.startsAt+210*60000),exclusive=new Date(+p.endsAt+210*60000);
    const where:Prisma.EmployeeProfileWhereInput={hireDate:{lt:exclusive},OR:[{terminationDate:null},{terminationDate:{gte:first}}]};
    const total=await tx.employeeProfile.count({where});
    const people=await tx.employeeProfile.findMany({where,orderBy:{userId:"asc"},skip:(page-1)*REVIEW_BATCH_SIZE,take:REVIEW_BATCH_SIZE,select:{userId:true,personnelCode:true,user:{select:{fullName:true}}}});
    const rows:ReviewBatchRow[]=[];
    for(const employee of people)rows.push(await classifyReviewEmployee(tx,actor,periodId,p.revision,now,employee));
    const result:ReviewBatchPage={periodId,revision:p.revision,periodStatus:p.status,reviewOnly:true,payrollIntegrated:false,canClose:false,page,pageSize:REVIEW_BATCH_SIZE,total,rows};return result;
  },{isolationLevel:"RepeatableRead",timeout:60000});
}
export async function saveReviewBatch(actor:OvertimeActor,input:ReviewBatchInput){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireHrReviewer(tx,actor,now);
    const entries=[...input.entries].sort((a,b)=>a.employeeUserId<b.employeeUserId?-1:a.employeeUserId>b.employeeUserId?1:0);
    if(entries.some(e=>e.employeeUserId===actor.userId))throw new OvertimeError("ثبت کارکرد شخصی مجاز نیست.",403);
    // Same lock order as single review: employees (deterministically), then period.
    for(const e of entries){const r=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "User" WHERE id=${e.employeeUserId} FOR UPDATE`;if(r.length!==1)throw new OvertimeError("کارمند یافت نشد.",404);}
    const lock=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id=${input.periodId} FOR UPDATE`;
    if(lock.length!==1)throw new OvertimeError("دوره یافت نشد.",404);
    const p=await getPeriod(tx,input.periodId);
    if(p.revision!==input.revision)throw new OvertimeError("نسخه دوره تغییر کرده است؛ فهرست را تازه‌سازی کنید.");
    const bases=[];
    for(const e of entries){
      const b=await readReviewBasis(tx,{periodId:input.periodId,employeeUserId:e.employeeUserId},now);
      if(b.period.revision!==input.revision||b.evidenceKey!==e.evidenceKey)throw new OvertimeError("شواهد یکی از کارکنان تغییر کرده است؛ هیچ نسخه‌ای ثبت نشد.");
      bases.push(b);
    }
    const rows=[];
    for(const b of bases){const saved=await persistReviewBasis(tx,actor,b);rows.push({employeeUserId:saved.scope.employeeUserId,evidenceKey:saved.scope.evidenceKey,snapshotId:saved.id});}
    return {periodId:input.periodId,revision:input.revision,reviewOnly:true,payrollIntegrated:false,rows};
  },{isolationLevel:"Serializable",timeout:60000});
}

/** One repeatable snapshot of the full bounded roster. Not a close certificate. */
export async function readPeriodReviewReadiness(actor:OvertimeActor,periodId:string){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireHrReviewer(tx,actor,now);
    const p=await getPeriod(tx,periodId);
    const first=new Date(+p.startsAt+210*60000),exclusive=new Date(+p.endsAt+210*60000);
    const where:Prisma.EmployeeProfileWhereInput={hireDate:{lt:exclusive},OR:[{terminationDate:null},{terminationDate:{gte:first}}]};
    const total=await tx.employeeProfile.count({where});
    // Never label an incomplete or excessively expensive scan as ready.
    if(total>100)throw new OvertimeError("بررسی یکجای بیش از ۱۰۰ کارمند پشتیبانی نمی‌شود؛ از بازبینی صفحه‌ای استفاده کنید.",409);
    const people=await tx.employeeProfile.findMany({where,orderBy:{userId:"asc"},skip:0,take:100,select:{userId:true,personnelCode:true,user:{select:{fullName:true}}}});
    if(people.length!==total||new Set(people.map(e=>e.userId)).size!==total)throw new OvertimeError("فهرست مشمولان کامل نیست.");
    const counts={READY:0,SAVED:0,STALE:0,BLOCKED:0,SELF_REVIEW:0};
    for(const employee of people){const row=await classifyReviewEmployee(tx,actor,periodId,p.revision,now,employee);counts[row.state]++;}
    const result:PeriodReviewReadiness={periodId,revision:p.revision,periodStatus:p.status,asOf:now.toISOString(),total,counts,allCurrent:total>0&&counts.SAVED===total&&["OPEN","REOPENED"].includes(p.status),reviewOnly:true,payrollIntegrated:false,canClose:false};return result;
  },{isolationLevel:"RepeatableRead",timeout:120000});
}
