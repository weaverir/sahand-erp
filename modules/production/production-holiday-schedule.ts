import type { Prisma } from '@/generated/prisma/client';
import { isExceptionalDay } from '../attendance/exceptional-shift-policy';
import { resolveRequiredShift } from '../attendance/required-shift-policy';
import { getTehranWorkDateBounds } from '../attendance/tehran-work-date-bounds';
import type { Segment } from './assignment-planning-policy';

type SessionWindow = { workDate: Date; startsAt: Date; endsAt: Date };
/** null = ordinary day: caller retains existing weekly schedule checks.
 * Empty = unavailable, never fall back to ordinary weekly capacity on holidays.
 * Optional attendance is not firm production capacity. */
export async function productionHolidaySchedule(tx: Prisma.TransactionClient, userId: string, session: SessionWindow): Promise<{segments: Segment[]; exceptionalShiftId: string | null} | null> {
  const {workDate, startsAt, endsAt}=session;
  const unavailable={segments:[],exceptionalShiftId:null};
  const bounds=getTehranWorkDateBounds(workDate);
  if (!(bounds.startsAt<=startsAt && startsAt<bounds.endsAt && startsAt<endsAt)) return unavailable;
  const holidays=await tx.holidayCalendarDay.findMany({where:{date:workDate,calendar:{isActive:true}},select:{isHoliday:true,isWorkingDayOverride:true},take:2});
  if(holidays.length>1)return unavailable;
  if(!isExceptionalDay(workDate,holidays[0]))return null;
  if(endsAt>bounds.endsAt)return unavailable;
  const [assignments,exceptionalShifts,leave]=await Promise.all([
    tx.employeeAssignment.findMany({where:{userId,isPrimary:true,assignmentType:'PRIMARY',startDate:{lt:bounds.endsAt},OR:[{endDate:null},{endDate:{gt:bounds.startsAt}}]},select:{id:true,organizationUnitId:true,isPrimary:true,assignmentType:true,status:true,startDate:true,endDate:true},take:3}),
    tx.exceptionalShift.findMany({where:{employeeAssignment:{userId},workDate,status:'APPROVED'},select:{id:true,employeeAssignmentId:true,workDate:true,startsAt:true,endsAt:true,mandatory:true,status:true,version:true,reviewedAt:true,reviewedByUserId:true},take:2}),
    tx.leaveRequest.findFirst({where:{employeeUserId:userId,status:'APPROVED',startAt:{lt:endsAt},endAt:{gt:startsAt}},select:{id:true}}),
  ]);
  if(leave||assignments.length!==1||assignments[0].status!=='ACTIVE'||exceptionalShifts.length!==1||exceptionalShifts[0].version!==2)return unavailable;
  const plan=resolveRequiredShift({date:workDate,assignments,schedules:[],shifts:[],holidays,exceptionalShifts});
  if(plan.issue||plan.source!=='EXCEPTIONAL'||!plan.sourceId||plan.intervals.length!==1)return unavailable;
  const interval=plan.intervals[0];
  const segment={startsAt:new Date(interval.startAt),endsAt:new Date(interval.endAt)};
  if(segment.startsAt>startsAt||segment.endsAt<endsAt)return unavailable;
  return {segments:[segment],exceptionalShiftId:plan.sourceId};
}
