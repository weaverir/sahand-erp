import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { OvertimeError, requireHrReviewer, type OvertimeActor } from './scheduled-overtime-service';
import { readReviewBasis } from './monthly-review-snapshot-service';
import { reviewPayloadKey } from './monthly-review-snapshot';
import { getJalaliMonthBounds } from './jalali-monthly-period';
import { parseFinalReleaseBasis, type FinalReleaseInput, type FinalReleaseReceipt, type FinalReleaseStatus } from './monthly-final-release-contract';
const action='MONTHLY_WORK_FINAL_RELEASE_V1', entityType='AttendanceMonthlyPeriod';
type Tx=Prisma.TransactionClient;
async function assertReleaseGuard(tx:Tx){
  const r=await tx.$queryRaw<Array<{enabled:boolean}>>`
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_catalog.pg_proc f ON f.oid=t.tgfoid
      JOIN pg_catalog.pg_namespace fn ON fn.oid=f.pronamespace
      WHERE n.nspname='public' AND c.relname='AuditLog' AND t.tgname='sahand_final_worktime_release_guard'
        AND fn.nspname='public' AND f.proname='sahand_guard_final_worktime_release' AND NOT t.tgisinternal
        AND t.tgenabled IN ('O','A') AND t.tgtype=31) AS enabled
  `;
  if(r.length!==1||r[0].enabled!==true)throw new OvertimeError('محافظ سند نهایی در دیتابیس فعال نیست.');
}
async function periodRoster(tx:Tx,periodId:string){
  const p=await tx.attendanceMonthlyPeriod.findUnique({where:{id:periodId},select:{id:true,revision:true,status:true,startsAt:true,endsAt:true,jalaliYear:true,jalaliMonth:true}});
  if(!p)throw new OvertimeError('دوره یافت نشد.',404);
  const bounds=getJalaliMonthBounds(p.jalaliYear,p.jalaliMonth);
  if(+p.startsAt!==+bounds.startsAt||+p.endsAt!==+bounds.endsAt)throw new OvertimeError('مرز دوره معتبر نیست.');
  const first=new Date(+p.startsAt+210*60000),exclusive=new Date(+p.endsAt+210*60000);
  const where:Prisma.EmployeeProfileWhereInput={hireDate:{lt:exclusive},OR:[{terminationDate:null},{terminationDate:{gte:first}}]};
  const count=await tx.employeeProfile.count({where});
  if(count<1||count>100)throw new OvertimeError('ثبت نهایی مستلزم فهرست کامل ۱ تا ۱۰۰ کارمند است.');
  const people=await tx.employeeProfile.findMany({where,orderBy:{userId:'asc'},skip:0,take:100,select:{userId:true}});
  const ids=people.map(e=>e.userId).sort();
  if(ids.length!==count||new Set(ids).size!==count)throw new OvertimeError('فهرست مشمولان کامل نیست.');
  return {p,ids};
}
async function latest(tx:Tx,periodId:string){
  // Sequence, not wall-clock ordering. Validate the immutable chain before use.
  const rows=await tx.auditLog.findMany({where:{action,entityType,entityId:periodId},select:{id:true,actorUserId:true,details:true,createdAt:true},take:1001});
  if(rows.length>1000)throw new OvertimeError('تاریخچه نسخه نهایی نیازمند بررسی است.');
  const chain=rows.map(r=>{
    const d=r.details as Record<string,unknown>|null;
    if(!d||!r.actorUserId||!Number.isSafeInteger(d.sequence)||Number(d.sequence)<1||d.sourceLocked!==false||d.payrollIntegrated!==false||d.worktimeFinalized!==true)throw new OvertimeError('سند نهایی ذخیره‌شده نامعتبر است.');
    let basis;try{basis=parseFinalReleaseBasis(d.basis);}catch{throw new OvertimeError('سند نهایی ذخیره‌شده نامعتبر است.');}
    if(basis.periodId!==periodId||d.evidenceKey!==reviewPayloadKey(basis)||!Number.isFinite(+r.createdAt))throw new OvertimeError('اثر انگشت سند نهایی نامعتبر است.');
    return {id:r.id,actorUserId:r.actorUserId,createdAt:r.createdAt,basis,evidenceKey:String(d.evidenceKey),sequence:Number(d.sequence),previousReleaseId:d.previousReleaseId};
  }).sort((a,b)=>a.sequence-b.sequence);
  if(chain.some((r,i)=>r.sequence!==i+1||r.previousReleaseId!==(i?chain[i-1].id:null)))throw new OvertimeError('زنجیره نسخه نهایی نامعتبر است.');
  return chain.at(-1)??null;
}
type Release=NonNullable<Awaited<ReturnType<typeof latest>>>;
function receipt(r:Release):FinalReleaseReceipt{return {releaseId:r.id,periodId:r.basis.periodId,revision:r.basis.revision,evidenceKey:r.evidenceKey,sequence:r.sequence,count:r.basis.entries.length,releasedAt:r.createdAt.toISOString(),worktimeFinalized:true,sourceLocked:false,payrollIntegrated:false};}
async function freshBasis(tx:Tx,periodId:string,now:Date,roster:Awaited<ReturnType<typeof periodRoster>>){
  if(!['OPEN','REOPENED'].includes(roster.p.status)||now<roster.p.endsAt)throw new OvertimeError('فقط دوره باز و پایان‌یافته قابل ثبت نهایی است.');
  const entries=[],worktime=[];
  for(const employeeUserId of roster.ids){
    const b=await readReviewBasis(tx,{periodId,employeeUserId},now);
    if(b.period.revision!==roster.p.revision)throw new OvertimeError('نسخه دوره تغییر کرده است.');
    const row=await tx.monthlyWorkReviewSnapshot.findFirst({where:{periodId,employeeUserId,periodRevision:roster.p.revision,evidenceKey:b.evidenceKey},select:{id:true,reviewerUserId:true,payload:true}});
    if(!row||row.reviewerUserId===employeeUserId||reviewPayloadKey(row.payload)!==b.evidenceKey)throw new OvertimeError('نسخه بازبینی معتبر برای همه کارکنان ثبت نشده است.');
    entries.push({employeeUserId,snapshotId:row.id,evidenceKey:b.evidenceKey});
    // Exact worktime values only. Do not serialize raw punches, HR reasons or rates.
    const {summary,candidate}=b.payload;
    worktime.push({employeeUserId,snapshotId:row.id,evidenceKey:b.evidenceKey,origin:summary.origin,civil:summary.civil,ordinary:summary.ordinary,quantityNightExact:summary.quantityNightExact??null,special:candidate.special,carryRegular:candidate.carryRegular??null,boundary:candidate.boundary??null,totals:candidate.totals,approvedOvertime:candidate.approvedOvertime});
  }
  const basis=parseFinalReleaseBasis({schemaVersion:1,periodId,revision:roster.p.revision,entries});
  return {basis,evidenceKey:reviewPayloadKey(basis),worktime};
}
export async function readFinalRelease(actor:OvertimeActor,periodId:string,exportData=false){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireHrReviewer(tx,actor,now);await assertReleaseGuard(tx);
    const roster=await periodRoster(tx,periodId),previous=await latest(tx,periodId);
    const base={periodId,revision:roster.p.revision,count:roster.ids.length,sourceLocked:false as const,payrollIntegrated:false as const};
    let f;try{f=await freshBasis(tx,periodId,now,roster);}catch(e){if(!(e instanceof OvertimeError)||exportData)throw e;return {...base,state:previous?'STALE':'BLOCKED',input:null,receipt:previous?receipt(previous):null,message:e.message} satisfies FinalReleaseStatus;}
    const current=previous?.evidenceKey===f.evidenceKey;
    if(exportData){if(!current||!previous)throw new OvertimeError('نسخه نهایی جاری نیست؛ خروجی مجاز نیست.');return {receipt:receipt(previous),unit:'milliseconds' as const,worktime:f.worktime};}
    return {...base,state:current?'CURRENT':'READY',input:current?null:{periodId,revision:roster.p.revision,evidenceKey:f.evidenceKey,previousReleaseId:previous?.id??null},receipt:previous?receipt(previous):null,message:current?null:'همه نسخه‌های بازبینی با شواهد فعلی منطبق‌اند.'} satisfies FinalReleaseStatus;
  },{isolationLevel:'RepeatableRead',timeout:120000});
}
export async function saveFinalRelease(actor:OvertimeActor,input:FinalReleaseInput){
  return prisma.$transaction(async tx=>{
    const now=new Date();await requireHrReviewer(tx,actor,now);await assertReleaseGuard(tx);
    const roster=await periodRoster(tx,input.periodId);
    for(const employeeUserId of roster.ids){const rows=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "User" WHERE id=${employeeUserId} FOR UPDATE`;if(rows.length!==1)throw new OvertimeError('فهرست کارکنان تغییر کرده است.');}
    const lock=await tx.$queryRaw<Array<{id:string}>>`SELECT id FROM "AttendanceMonthlyPeriod" WHERE id=${input.periodId} FOR UPDATE`;
    if(lock.length!==1)throw new OvertimeError('دوره یافت نشد.',404);
    const lockedRoster=await periodRoster(tx,input.periodId);
    if(lockedRoster.p.revision!==input.revision||JSON.stringify(lockedRoster.ids)!==JSON.stringify(roster.ids))throw new OvertimeError('نسخه دوره یا فهرست کارکنان تغییر کرده است.');
    const previous=await latest(tx,input.periodId),f=await freshBasis(tx,input.periodId,now,lockedRoster);
    if(f.evidenceKey!==input.evidenceKey)throw new OvertimeError('شواهد کارکرد تغییر کرده است؛ هیچ سندی ثبت نشد.');
    if(previous?.evidenceKey===f.evidenceKey)return receipt(previous);
    if((previous?.id??null)!==input.previousReleaseId)throw new OvertimeError('نسخه نهایی دیگری ثبت شده است.');
    const sequence=(previous?.sequence??0)+1;
    if(sequence>1000)throw new OvertimeError('تاریخچه نسخه نهایی نیازمند بررسی است.');
    const details={basis:f.basis,evidenceKey:f.evidenceKey,sequence,previousReleaseId:previous?.id??null,worktimeFinalized:true,sourceLocked:false,payrollIntegrated:false};
    // The release is an audit event referencing immutable review snapshots.
    // No mutation of old minute-based summary, payroll, or period status.
    const saved=await tx.auditLog.create({data:{actorUserId:actor.userId,action,entityType,entityId:input.periodId,details:details as Prisma.InputJsonObject},select:{id:true,createdAt:true}});
    return receipt({id:saved.id,actorUserId:actor.userId,createdAt:saved.createdAt,...details});
  },{isolationLevel:'Serializable',timeout:120000});
}
