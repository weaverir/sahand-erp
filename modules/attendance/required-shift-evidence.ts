import type { Prisma } from "@/generated/prisma/client";
import { shiftWeekStart } from "./required-shift-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

/** Shared DB evidence for the daily punch and leave engines. The caller owns
 * the transaction; never read through a separate Prisma client. */
export async function readRequiredShiftEvidence(db: Prisma.TransactionClient, employeeUserId: string, dates: readonly Date[]) {
  if (!dates.length || dates.length > 33) throw new Error("بازه تاریخ شیفت نامعتبر است");
  for (const date of dates) getTehranWorkDateBounds(date);
  if (dates.some((date,i)=>i>0 && date.getTime()<=dates[i-1].getTime())) throw new Error("تاریخ‌های شیفت باید مرتب و یکتا باشند");
  const assignments = await db.employeeAssignment.findMany({
    where:{userId:employeeUserId},
    select:{id:true,organizationUnitId:true,isPrimary:true,assignmentType:true,status:true,startDate:true,endDate:true},
  });
  const assignmentIds=assignments.map(a=>a.id);
  const [schedules,holidays,shifts,exceptionalShifts]=await Promise.all([
    db.employeeShiftSchedule.findMany({
      where:{employeeUserId,status:'APPROVED',weekStartDate:{in:[...new Set(dates.map(shiftWeekStart))].map(t=>new Date(t))}},
      select:{id:true,version:true,weekStartDate:true,segments:{select:{workDate:true,startsAt:true,endsAt:true,requiredMinutes:true}}},
    }),
    db.holidayCalendarDay.findMany({
      where:{date:{gte:dates[0],lte:dates[dates.length-1]},calendar:{isActive:true}},
      select:{date:true,isHoliday:true,isWorkingDayOverride:true},
    }),
    db.shiftAssignment.findMany({
      where:{isActive:true,shift:{isActive:true},validFrom:{lte:dates[dates.length-1]},AND:[
        {OR:[{validTo:null},{validTo:{gte:dates[0]}}]},
        {OR:[{targetType:'EMPLOYEE',employeeAssignmentId:{in:assignmentIds}},{targetType:'UNIT',organizationUnitId:{in:[...new Set(assignments.map(a=>a.organizationUnitId))]}},{targetType:'COMPANY'}]},
      ]},
      select:{id:true,targetType:true,employeeAssignmentId:true,organizationUnitId:true,validFrom:true,validTo:true,isActive:true,shift:{select:{isActive:true,days:{select:{dayOfWeek:true,dayType:true,isWorkingDay:true,startMinute:true,endMinute:true,requiredMinutes:true}}}}},
    }),
    db.exceptionalShift.findMany({where:{employeeAssignmentId:{in:assignmentIds},status:'APPROVED',workDate:{in:[...dates]}}}),
  ]);
  return { assignments, schedules, holidays, shifts, exceptionalShifts };
}
