import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { authenticateRequest, assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { nextUndecidedStep } from '@/modules/attendance/leave-request-policy';
import { getLeaveReviewerContext, canReviewCurrentLeave } from '@/modules/attendance/leave-reviewer-context';
import { assertAttendanceIntervalWritable } from '@/modules/attendance/monthly-period-write-guard';
import { resolveLeaveSchedule } from '@/modules/attendance/leave-schedule-resolver';
import { ClosedMonthlyPeriodError } from '@/modules/attendance/monthly-period-lock-policy';
function sameLeaveSnapshot(value: unknown, expected: Awaited<ReturnType<typeof resolveLeaveSchedule>>): boolean {
  if(!value || typeof value!=='object' || Array.isArray(value))return false;
  const old=value as Record<string,unknown>;
  return old.version===1 && old.minutes===expected.minutes && Array.isArray(old.intervals) && old.intervals.length===expected.intervals.length && old.intervals.every((row,i)=>row && typeof row==='object' && row.startAt===expected.intervals[i].startAt && row.endAt===expected.intervals[i].endAt);
}
const send=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}) {
  let actorId:string;
  try {assertSameOriginRequest(request);actorId=(await authenticateRequest(request)).id;}catch{return send({error:'دسترسی معتبر نیست.'},403);}
  const {id}=await context.params;
  if(!id || id.length>128) return send({error:'شناسه نامعتبر است.'},400);
  let decision:'APPROVED'|'REJECTED',note:string,expectedStepOrder:number|undefined;
  try {const body:unknown=await request.json();if(!body||typeof body!=='object'||Array.isArray(body))throw Error();const b=body as Record<string,unknown>;if(b.decision!=='APPROVED'&&b.decision!=='REJECTED'||typeof b.note!=='string'||b.note.length>1000)throw Error();decision=b.decision;note=b.note.trim();if(b.expectedStepOrder!==undefined){if(typeof b.expectedStepOrder!=='number'||!Number.isSafeInteger(b.expectedStepOrder)||b.expectedStepOrder<1)throw Error();expectedStepOrder=b.expectedStepOrder;}}catch{return send({error:'اطلاعات تصمیم نامعتبر است.'},400);}
  try {
    const result=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "LeaveRequest" WHERE id = ${id} FOR UPDATE`;
      const leave=await tx.leaveRequest.findUnique({where:{id},include:{approvalSteps:{orderBy:{stepOrder:'asc'}},employeeAssignment:{select:{managerAssignmentId:true,organizationUnitId:true}}}});
      if(!leave) throw Error('NOT_FOUND');
      if(!['PENDING','PARTIALLY_APPROVED'].includes(leave.status))throw Error('ALREADY_DECIDED');
      if(leave.employeeUserId===actorId)throw Error('SELF_APPROVAL');
      const step=nextUndecidedStep(leave.approvalSteps);
      if(!step || (expectedStepOrder!==undefined && step.stepOrder!==expectedStepOrder))throw Error('ALREADY_DECIDED');
      const actor=await getLeaveReviewerContext(tx,actorId);
      if(!actor || !canReviewCurrentLeave(actorId,actor,leave))throw Error('NO_PERMISSION');
      // Lock every monthly period overlapping this leave before changing approval or ledger.
      const guardedEnd = leave.endAt > leave.startAt ? leave.endAt : new Date(leave.startAt.getTime() + 1);
      await assertAttendanceIntervalWritable(tx, leave.startAt, guardedEnd);
      const final=decision==='REJECTED' || leave.approvalSteps.every(s=>s.id===step.id||s.decision==='APPROVED');
      const status=decision==='REJECTED'?'REJECTED':final?'APPROVED':'PARTIALLY_APPROVED';
      let schedule: Awaited<ReturnType<typeof resolveLeaveSchedule>> | undefined;
      if(status==='APPROVED'){
        try { schedule=await resolveLeaveSchedule(leave.employeeUserId,leave.startAt,leave.endAt,tx); }
        catch(e){throw Error('LEAVE_SCHEDULE:'+ (e instanceof Error?e.message:'برنامه معتبر یافت نشد.'));}
        const previous=leave.leaveScheduleSnapshot;
        if(schedule.minutes<=0 || schedule.minutes!==leave.requestedMinutes || (previous!==null && previous!==undefined && !sameLeaveSnapshot(previous,schedule))) throw Error('LEAVE_CHANGED');
      }
      await tx.leaveApprovalStep.update({where:{id:step.id},data:{decision,reviewerUserId:actorId,decidedAt:new Date(),note:note||null}});
      await tx.leaveRequest.update({where:{id},data:{status,decidedAt:final?new Date():null,approvedMinutes:status==='APPROVED'?leave.requestedMinutes:null,...(schedule?{leaveScheduleSnapshot:schedule}:{})}});
      if(status==='APPROVED'){
        const date=new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn',{timeZone:'Asia/Tehran',year:'numeric',month:'numeric'}).formatToParts(leave.startAt);
        const get=(key:string)=>Number(date.find(p=>p.type===key)?.value);
        await tx.leaveLedgerEntry.create({data:{employeeUserId:leave.employeeUserId,leaveTypeKey:leave.leaveTypeKey,jalaliYear:get('year'),jalaliMonth:get('month'),entryType:'APPROVED_USAGE',minutes:-leave.requestedMinutes,idempotencyKey:`usage:${leave.id}`,leaveRequestId:leave.id,createdByUserId:actorId,note:'کسر مرخصی پس از تأیید نهایی'}});
      }
      return {id,status};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    return send({request:result});
  }catch(e){
    if(e instanceof ClosedMonthlyPeriodError)return send({error:e.message},409);
    if(e instanceof Error){if(e.message.startsWith('LEAVE_SCHEDULE:'))return send({error:e.message.slice('LEAVE_SCHEDULE:'.length)},409);if(e.message==='LEAVE_CHANGED')return send({error:'برنامه کاری یا مدت مرخصی تغییر کرده است؛ درخواست باید لغو یا رد و مجدداً ثبت شود.'},409);if(e.message==='NOT_FOUND')return send({error:'درخواست یافت نشد.'},404);if(e.message==='NO_PERMISSION'||e.message==='SELF_APPROVAL')return send({error:'مجوز تأیید این مرحله را ندارید.'},403);if(e.message==='ALREADY_DECIDED')return send({error:'درخواست قبلاً تعیین تکلیف شده است.'},409);}
    if(e instanceof Prisma.PrismaClientKnownRequestError&&(e.code==='P2002'||e.code==='P2034'))return send({error:'درخواست همزمان یا تکراری است.'},409);
    console.error('leave decision',e);return send({error:'ثبت تصمیم ناموفق بود.'},500);
  }
}
