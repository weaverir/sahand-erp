import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authenticateRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { checkPermission } from "@/modules/permissions/access-control";
import { parseExceptionalRequest, parseExceptionalReview, parseExceptionalChange, exceptionalInterval, isExceptionalDay } from "@/modules/attendance/exceptional-shift-policy";
import { getTehranWorkDateBounds } from "@/modules/attendance/tehran-work-date-bounds";
import { assertAttendanceIntervalWritable } from "@/modules/attendance/monthly-period-write-guard";
import { resolveRequiredShift } from "@/modules/attendance/required-shift-policy";
import { runShiftWrite } from "@/modules/shifts/shift-write-transaction";

const headers = { "Cache-Control": "private, no-store" };
const fail = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
class ShiftError extends Error { constructor(message: string, readonly status = 409) { super(message); } }
const select = { id:true, employeeAssignmentId:true, workDate:true, startsAt:true, endsAt:true, mandatory:true, title:true, reason:true, status:true, version:true, reviewedAt:true, reviewReason:true, cancelledAt:true, cancellationReason:true, replacesShiftId:true, employeeAssignment:{select:{user:{select:{fullName:true}}, organizationUnit:{select:{name:true}}}} } as const;

async function requireGrant(tx: Prisma.TransactionClient, userId: string, key: string, assignmentId: string | null, hr: boolean) {
  const result = await checkPermission({userId, permission:key, ...(assignmentId ? {assignmentId} : {})},tx);
  if (!result.allowed || !result.scopes.includes("ALL") || !await tx.permission.findUnique({where:{key},select:{id:true}})) throw new ShiftError("مجوز کافی ندارید",403);
  if (!hr) return;
  const now = new Date();
  const active = { isActive:true, OR:[{expiresAt:null},{expiresAt:{gt:now}}], role:{isActive:true,key:"hr_manager"} } as const;
  // Role filter is intentional: shift approval is a business decision, not system administration.
  const user = await tx.user.findFirst({where:{id:userId,isActive:true,accessLevel:"ERP",isSystem:false},select:{roles:{where:{...active,OR:[...active.OR]},select:{id:true}},employeeAssignments:{where:{id:assignmentId ?? "",status:"ACTIVE",startDate:{lte:now},OR:[{endDate:null},{endDate:{gt:now}}]},select:{roles:{where:{...active,OR:[...active.OR]},select:{id:true}}}}}});
  if (result.isSystemAdmin || !user || (!user.roles.length && !user.employeeAssignments.some(a=>a.roles.length))) throw new ShiftError("فقط مدیر منابع انسانی مجاز به بررسی است",403);
}
async function holidayAndPeriod(tx: Prisma.TransactionClient, day: Date) {
  const bounds = getTehranWorkDateBounds(day);
  if (bounds.startsAt <= new Date()) throw new ShiftError("در این مرحله شیفت استثنایی فقط برای روزهای آینده قابل ثبت یا تصویب است");
  await assertAttendanceIntervalWritable(tx,bounds.startsAt,bounds.endsAt);
  const holidays = await tx.holidayCalendarDay.findMany({where:{date:day,calendar:{isActive:true}},select:{isHoliday:true,isWorkingDayOverride:true}});
  if (holidays.length>1 || !isExceptionalDay(day,holidays[0])) throw new ShiftError("این تاریخ تعطیل معتبر نیست یا تقویم متناقض است");
}
async function validTarget(tx: Prisma.TransactionClient, id: string, start: Date, end: Date) {
  const target = await tx.employeeAssignment.findFirst({where:{id,isPrimary:true,assignmentType:"PRIMARY",status:"ACTIVE",startDate:{lte:start},OR:[{endDate:null},{endDate:{gte:end}}],user:{isActive:true,accessLevel:"ERP"}},select:{id:true,userId:true,organizationUnitId:true}});
  if (!target) throw new ShiftError("انتصاب اصلی معتبر برای شیفت یافت نشد");
  const others = await tx.employeeAssignment.count({where:{userId:target.userId,isPrimary:true,assignmentType:"PRIMARY",status:"ACTIVE",startDate:{lt:end},OR:[{endDate:null},{endDate:{gt:start}}]}});
  if (others!==1) throw new ShiftError("انتصاب اصلی هم‌پوشان است");
  return target;
}
async function checkPreviousNight(tx: Prisma.TransactionClient, target: {id:string;userId:string;organizationUnitId:string}, day: Date, start: Date) {
  const previous = new Date(day.getTime()-86400000);
  const weekStart = new Date(previous.getTime()-((previous.getUTCDay()+1)%7)*86400000);
  const assignments = await tx.employeeAssignment.findMany({where:{userId:target.userId},select:{id:true,organizationUnitId:true,isPrimary:true,assignmentType:true,status:true,startDate:true,endDate:true}});
  const [schedules, shifts, holidays, exceptionalShifts] = await Promise.all([
    tx.employeeShiftSchedule.findMany({where:{employeeUserId:target.userId,status:"APPROVED",weekStartDate:weekStart},select:{id:true,version:true,weekStartDate:true,segments:{select:{workDate:true,startsAt:true,endsAt:true,requiredMinutes:true}}}}),
    tx.shiftAssignment.findMany({where:{isActive:true,shift:{isActive:true},OR:[{targetType:"COMPANY"},{targetType:"EMPLOYEE",employeeAssignment:{userId:target.userId}},{targetType:"UNIT",organizationUnitId:{in:[...new Set(assignments.map(a=>a.organizationUnitId))]}}]},select:{id:true,targetType:true,employeeAssignmentId:true,organizationUnitId:true,validFrom:true,validTo:true,isActive:true,shift:{select:{isActive:true,days:{select:{dayOfWeek:true,dayType:true,isWorkingDay:true,startMinute:true,endMinute:true,requiredMinutes:true}}}}}}),
    tx.holidayCalendarDay.findMany({where:{date:previous,calendar:{isActive:true}},select:{isHoliday:true,isWorkingDayOverride:true}}),
    tx.exceptionalShift.findMany({where:{employeeAssignment:{userId:target.userId},workDate:previous,status:"APPROVED"}}),
  ]);
  const plan = resolveRequiredShift({date:previous,schedules,assignments,shifts,holidays,exceptionalShifts});
  if (plan.issue || plan.intervals.some(i=>Date.parse(i.endAt)>start.getTime())) throw new ShiftError("شیفت روز قبل نامعتبر یا با شیفت استثنایی هم‌پوشان است");
}
async function assertNoDependentWork(tx: Prisma.TransactionClient, userId: string, day: Date, exceptionId: string) {
  const bounds = getTehranWorkDateBounds(day);
  if (await tx.attendanceRecord.findFirst({where:{OR:[{exceptionalShiftId:exceptionId},{employeeAssignment:{userId},workDate:day}]},select:{id:true}})) throw new ShiftError("رکورد حضور قبلاً ایجاد شده است");
  const overlap={startsAt:{lt:bounds.endsAt},endsAt:{gt:bounds.startsAt}};
  if (await tx.productionShiftSession.findFirst({where:{supervisorUserId:userId, ...overlap},select:{id:true}}) ||
      await tx.productionMachineAssignment.findFirst({where:{operatorUserId:userId,session:overlap},select:{id:true}})) throw new ShiftError("جلسه یا تخصیص تولید وابسته وجود دارد؛ ابتدا برنامه تولید تعیین تکلیف شود");
  // Check the whole civil date, not just the old/new interval: a change can affect a leave in the gap.
  if (await tx.leaveRequest.findFirst({where:{employeeUserId:userId,status:{in:["PENDING","PARTIALLY_APPROVED","APPROVED"]},startAt:{lt:bounds.endsAt},endAt:{gt:bounds.startsAt}},select:{id:true}})) throw new ShiftError("مرخصی فعال در این تاریخ وجود دارد؛ ابتدا تطبیق مرخصی انجام شود");
}
async function invalidatePeriod(tx: Prisma.TransactionClient, day: Date) {
  const {startsAt,endsAt}=getTehranWorkDateBounds(day);
  const interval={startsAt:{lt:endsAt},endsAt:{gt:startsAt}};
  await tx.attendanceMonthlyPeriod.updateMany({where:{...interval,status:{in:["OPEN","REOPENED"]}},data:{calculatedAt:null,revision:{increment:1}}});
  await tx.attendanceMonthlyPeriod.updateMany({where:{...interval,status:{in:["CALCULATING","PENDING_REVIEW"]}},data:{status:"REOPENED",calculatedAt:null,revision:{increment:1}}});
}
export async function GET(request: NextRequest) {
  let auth: Awaited<ReturnType<typeof authorizeGlobalRequest>>;
  try { auth=await authorizeGlobalRequest(request,"attendance.shift.view"); } catch { return fail("مجوز مشاهده ندارید",403); }
  const params = request.nextUrl.searchParams;
  const day = params.get("workDate") ?? "";
  const date = new Date(day+"T00:00:00Z");
  if ([...params.keys()].join(",")!=="workDate" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==day) return fail("تاریخ نامعتبر است",400);
  try {
    const rows = await prisma.exceptionalShift.findMany({where:{workDate:date},select,orderBy:[{createdAt:"desc"},{id:"asc"}],take:501});
    const capability=async(key:string, hr:boolean)=>{try{await requireGrant(prisma,auth.user.id,key,auth.assignmentId,hr);return true;}catch(e){if(e instanceof ShiftError&&e.status===403)return false;throw e;}};
    const [canCreate,canReview]=await Promise.all([capability("attendance.shift.create",false),capability("attendance.shift.update",true)]);
    const isFutureDate=getTehranWorkDateBounds(date).startsAt>new Date();
    return NextResponse.json({rows:rows.slice(0,500),truncated:rows.length>500,canCreate,canReview,isFutureDate},{headers});
  } catch { return fail("خواندن شیفت‌ها ممکن نشد",500); }
}
export async function POST(request: NextRequest) {
  try { assertSameOriginRequest(request); } catch { return fail("مبدأ درخواست مجاز نیست",403); }
  try { await authenticateRequest(request); } catch { return fail("ابتدا وارد شوید",401); }
  let body: unknown;
  try { body=await request.json(); } catch { return fail("درخواست نامعتبر است",400); }
  const review = !!body && typeof body==="object" && "action" in body;
  const key = review ? "attendance.shift.update" : "attendance.shift.create";
  let auth: Awaited<ReturnType<typeof authorizeGlobalRequest>>;
  try { auth=await authorizeGlobalRequest(request,key); } catch { return fail("مجوز کافی ندارید",403); }
  try {
    if (review && body && typeof body === "object" && "action" in body && (body.action === "CANCEL" || body.action === "AMEND")) {
      let input: ReturnType<typeof parseExceptionalChange>;
      try { input=parseExceptionalChange(body); } catch(e) { return fail(e instanceof Error?e.message:"درخواست نامعتبر است",400); }
      const result=await runShiftWrite(async tx=>{
        await requireGrant(tx,auth.user.id,key,auth.assignmentId,true);
        const row=await tx.exceptionalShift.findUnique({where:{id:input.id}});
        if (!row || row.status!=="APPROVED" || row.version!==input.version) throw new ShiftError("شیفت تغییر کرده است؛ فهرست را تازه کنید");
        const bounds=getTehranWorkDateBounds(row.workDate);
        if (bounds.startsAt<=new Date()) throw new ShiftError("تغییر شیفت فقط پیش از آغاز روز اجرا مجاز است");
        await assertAttendanceIntervalWritable(tx,bounds.startsAt,bounds.endsAt);
        try { exceptionalInterval(row,row.workDate); } catch { throw new ShiftError("شواهد تصویب شیفت معتبر نیست"); }
        const target=await validTarget(tx,row.employeeAssignmentId,row.startsAt,row.endsAt);
        if (target.userId===auth.user.id) throw new ShiftError("تغییر شیفت شخصی مجاز نیست",403);
        await assertNoDependentWork(tx,target.userId,row.workDate,row.id);
        const replacement=input.action==="AMEND" ? parseExceptionalRequest({assignmentIds:[row.employeeAssignmentId],workDate:row.workDate.toISOString().slice(0,10),start:input.start,end:input.end,title:input.title,mandatory:input.mandatory,reason:input.reason}) : null;
        if(replacement){
          await holidayAndPeriod(tx,row.workDate);
          await validTarget(tx,row.employeeAssignmentId,replacement.startsAt,replacement.endsAt);
          await checkPreviousNight(tx,target,row.workDate,replacement.startsAt);
          if(+row.startsAt===+replacement.startsAt&&+row.endsAt===+replacement.endsAt&&row.title===replacement.title&&row.mandatory===replacement.mandatory) throw new ShiftError("تغییری در برنامه ثبت نشده است",400);
        }
        const now=new Date();
        if(now>=bounds.startsAt) throw new ShiftError("روز اجرا آغاز شده است");
        const updated=await tx.exceptionalShift.updateMany({where:{id:row.id,status:"APPROVED",version:2},data:{status:"CANCELLED",version:3,cancelledAt:now,cancelledByUserId:auth.user.id,cancellationReason:input.reason}});
        if(updated.count!==1) throw new ShiftError("شیفت تغییر کرده است");
        const next=replacement?await tx.exceptionalShift.create({data:{employeeAssignmentId:row.employeeAssignmentId,workDate:row.workDate,startsAt:replacement.startsAt,endsAt:replacement.endsAt,title:replacement.title,mandatory:replacement.mandatory,reason:input.reason,requestedByUserId:auth.user.id,status:"APPROVED",version:2,reviewedAt:now,reviewedByUserId:auth.user.id,reviewReason:input.reason,replacesShiftId:row.id},select}):null;
        await tx.auditLog.create({data:{actorUserId:auth.user.id,entityType:"ExceptionalShift",entityId:row.id,action:"CANCEL",details:{reason:input.reason,version:3,replacementShiftId:next?.id??null}}});
        if(next) await tx.auditLog.create({data:{actorUserId:auth.user.id,entityType:"ExceptionalShift",entityId:next.id,action:"APPROVE",details:{reason:input.reason,version:2,replacesShiftId:row.id}}});
        await invalidatePeriod(tx,row.workDate);
        return {row:await tx.exceptionalShift.findUniqueOrThrow({where:{id:row.id},select}),replacement:next};
      });
      return NextResponse.json(result,{headers});
    }
    if (review) {
      let input: ReturnType<typeof parseExceptionalReview>;
      try { input=parseExceptionalReview(body); } catch (e) { return fail(e instanceof Error?e.message:"درخواست نامعتبر است",400); }
      const result = await runShiftWrite(async tx=>{
        await requireGrant(tx,auth.user.id,key,auth.assignmentId,true);
        const row = await tx.exceptionalShift.findUnique({where:{id:input.id}});
        if (!row || row.status!=="PENDING" || row.version!==input.version) throw new ShiftError("درخواست تغییر کرده است؛ فهرست را تازه کنید");
        const bounds=getTehranWorkDateBounds(row.workDate);
        await assertAttendanceIntervalWritable(tx,bounds.startsAt,bounds.endsAt);
        if (input.action==="APPROVE") {
          await holidayAndPeriod(tx,row.workDate);
          const target=await validTarget(tx,row.employeeAssignmentId,row.startsAt,row.endsAt);
          if (target.userId===auth.user.id) throw new ShiftError("تأیید شیفت شخصی مجاز نیست",403);
          await checkPreviousNight(tx,target,row.workDate,row.startsAt);
          await assertNoDependentWork(tx,target.userId,row.workDate,row.id);
        }
        const updated=await tx.exceptionalShift.updateMany({where:{id:row.id,version:1,status:"PENDING"},data:{status:input.action==="APPROVE"?"APPROVED":"REJECTED",version:2,reviewedAt:new Date(),reviewedByUserId:auth.user.id,reviewReason:input.reason}});
        if (updated.count!==1) throw new ShiftError("درخواست تغییر کرده است");
        await tx.auditLog.create({data:{actorUserId:auth.user.id,entityType:"ExceptionalShift",entityId:row.id,action:input.action,details:{reason:input.reason,version:2}}});
        if (input.action === "APPROVE") await invalidatePeriod(tx,row.workDate);
        return tx.exceptionalShift.findUniqueOrThrow({where:{id:row.id},select});
      });
      return NextResponse.json({row:result},{headers});
    }
    let input: ReturnType<typeof parseExceptionalRequest>;
    try { input=parseExceptionalRequest(body); } catch(e) { return fail(e instanceof Error?e.message:"درخواست نامعتبر است",400); }
    const rows=await runShiftWrite(async tx=>{
      await requireGrant(tx,auth.user.id,key,auth.assignmentId,false);
      await holidayAndPeriod(tx,input.workDate);
      const targets=await Promise.all(input.assignmentIds.map(id=>validTarget(tx,id,input.startsAt,input.endsAt)));
      if (new Set(targets.map(t=>t.userId)).size!==targets.length) throw new ShiftError("کارمند تکراری است");
      const results=[];
      for (const target of targets) {
        const row=await tx.exceptionalShift.create({data:{employeeAssignmentId:target.id,workDate:input.workDate,startsAt:input.startsAt,endsAt:input.endsAt,mandatory:input.mandatory,title:input.title,reason:input.reason,requestedByUserId:auth.user.id},select});
        await tx.auditLog.create({data:{actorUserId:auth.user.id,entityType:"ExceptionalShift",entityId:row.id,action:"CREATE",details:{reason:input.reason,mandatory:input.mandatory,workDate:input.workDate.toISOString(),startsAt:input.startsAt.toISOString(),endsAt:input.endsAt.toISOString()}}});
        results.push(row);
      }
      return results;
    });
    return NextResponse.json({rows},{status:201,headers});
  } catch (e) {
    if (e instanceof ShiftError) return fail(e.message,e.status);
    if (e instanceof Error && "statusCode" in e && e.statusCode===409) return fail(e.message,409);
    if (typeof e==="object" && e!==null && "code" in e && (e.code==="P2002" || e.code==="P2034")) return fail("شیفت تکراری یا تعارض ثبت؛ فهرست را تازه کنید",409);
    console.error("exceptional shift",e); return fail("ثبت شیفت ممکن نشد",500);
  }
}
