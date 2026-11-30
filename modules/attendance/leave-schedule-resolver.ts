import type { Prisma } from '@/generated/prisma/client';
import { prisma } from '@/libs/prisma';
import { calculateScheduledLeaveSnapshot, LeaveScheduleMissingError, type LeaveWorkDay } from './leave-duration-policy';
import { resolveRequiredShift, shiftWeekStart } from './required-shift-policy';
import { readRequiredShiftEvidence } from './required-shift-evidence';

const DAY = 86400000;
const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit' });
function tehranDay(date: Date): string {
  const parts = localDate.formatToParts(date);
  const value = (key: string) => parts.find(p => p.type === key)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function utcDay(date: string): Date { return new Date(`${date}T00:00:00.000Z`); }

/** Same trusted source/precedence as the monthly work engine. No fixed hours,
 * no client-supplied minutes. Include prior origin date for overnight shifts. */
export async function resolveLeaveSchedule(employeeUserId: string, startAt: Date, endAt: Date, db: Prisma.TransactionClient = prisma) {
  const start = startAt.getTime(), end = endAt.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end || end-start > 31*DAY) throw new Error('بازه مرخصی نامعتبر یا بیش از ۳۱ روز است.');
  const first = utcDay(tehranDay(startAt)).getTime();
  const last = utcDay(tehranDay(new Date(end - 1))).getTime();
  const dates = Array.from({length: (last-first)/DAY+2}, (_,i)=>new Date(first+(i-1)*DAY));
  const { assignments, schedules, holidays, shifts, exceptionalShifts } = await readRequiredShiftEvidence(db, employeeUserId, dates);
  const days: LeaveWorkDay[]=[];
  for(const date of dates){
    const key=date.toISOString().slice(0,10);
    const plan=resolveRequiredShift({date,schedules,assignments,shifts,exceptionalShifts,holidays:holidays.filter(h=>h.date.getTime()===date.getTime())});
    // Prior origin can only contribute an existing overnight interval. Unknown
    // prior evidence must not invent minutes, but ambiguity cannot be ignored
    // if that date has an assignment, a weekly plan, or an exceptional shift.
    if(date.getTime()<first){
      if(plan.issue && (assignments.some(a=>a.startDate.getTime()<first-210*60000 && (a.endDate===null || a.endDate.getTime()>date.getTime()-210*60000)) || schedules.some(s=>s.weekStartDate.getTime()===shiftWeekStart(date)) || exceptionalShifts.some(e=>e.workDate.getTime()===date.getTime()))) throw new Error(`${key}: ${plan.issue}`);
      if(!plan.intervals.some(i=>Date.parse(i.endAt)>start)) continue;
    }
    if(plan.issue) throw new Error(`${key}: ${plan.issue}`);
    if(plan.source==='NONE') throw new LeaveScheduleMissingError(key);
    // The resolver already applied calendar and exception policy. Do not
    // reinterpret the day or fall back to any lower-priority schedule.
    days.push({date:key,scheduleFound:true,isHoliday:false,isWorkingDayOverride:null,segments:plan.intervals.map(i=>({startsAt:new Date(i.startAt),endsAt:new Date(i.endAt)}))});
  }
  return calculateScheduledLeaveSnapshot(startAt,endAt,days);
}

export async function resolveLeaveMinutes(employeeUserId: string, startAt: Date, endAt: Date): Promise<number> {
  return (await prisma.$transaction(tx=>resolveLeaveSchedule(employeeUserId,startAt,endAt,tx),{isolationLevel:'RepeatableRead'})).minutes;
}
