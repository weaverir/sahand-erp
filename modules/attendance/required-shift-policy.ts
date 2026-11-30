import { exceptionalInterval, isExceptionalDay, type ExceptionalShiftEvidence } from "./exceptional-shift-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

export type ShiftInterval = { startAt: string; endAt: string };
export type ShiftDay = { dayOfWeek: number; dayType: string; isWorkingDay: boolean; startMinute: number | null; endMinute: number | null; requiredMinutes: number };
export type RecurringShift = { id: string; targetType: string; employeeAssignmentId: string | null; organizationUnitId: string | null; validFrom: Date; validTo: Date | null; isActive: boolean; shift: { isActive: boolean; days: ShiftDay[] } };
export type PrimaryAssignment = { id: string; organizationUnitId: string; isPrimary: boolean; assignmentType: string; status: string; startDate: Date; endDate: Date | null };
export type WeeklySchedule = { id: string; version: number; weekStartDate: Date; segments: { workDate: Date; startsAt: Date; endsAt: Date; requiredMinutes: number }[] };
export type HolidayEvidence = { isHoliday: boolean; isWorkingDayOverride: boolean | null };
export type RequiredShift = { source: "EXCEPTIONAL" | "HOLIDAY" | "WEEKLY" | "EMPLOYEE" | "UNIT" | "COMPANY" | "NONE" | "INVALID"; sourceId: string | null; intervals: ShiftInterval[]; requiredMinutes: number; issue: string | null };

const invalid = (issue: string): RequiredShift => ({ source: "INVALID", sourceId: null, intervals: [], requiredMinutes: 0, issue });
const none = (): RequiredShift => ({ source: "NONE", sourceId: null, intervals: [], requiredMinutes: 0, issue: null });
export function shiftWeekStart(date: Date): number {
  return date.getTime() - ((date.getUTCDay() + 1) % 7) * 86400000;
}
function checked(source: RequiredShift["source"], sourceId: string, segments: { startsAt: Date; endsAt: Date; requiredMinutes: number }[], date: Date): RequiredShift {
  const bounds = getTehranWorkDateBounds(date);
  const rows = [...segments].sort((a,b) => a.startsAt.getTime() - b.startsAt.getTime());
  let total = 0, last = -Infinity;
  const intervals: ShiftInterval[] = [];
  for (const s of rows) {
    const a = s.startsAt.getTime(), b = s.endsAt.getTime();
    if (!Number.isSafeInteger(s.requiredMinutes) || s.requiredMinutes <= 0 || !Number.isFinite(a) || !Number.isFinite(b) || a % 60000 !== 0 || b % 60000 !== 0 || a < bounds.startsAt.getTime() || a >= bounds.endsAt.getTime() || b <= a || b - a !== s.requiredMinutes * 60000 || a < last || b - a >= 86400000) return invalid("بازه یا موظفی شیفت نامعتبر یا هم‌پوشان است");
    total += s.requiredMinutes; last = b;
    intervals.push({ startAt: s.startsAt.toISOString(), endAt: s.endsAt.toISOString() });
  }
  if (total > 1440) return invalid("موظفی یک روز بیشتر از ۲۴ ساعت است");
  return { source, sourceId, intervals, requiredMinutes: total, issue: null };
}

/** Same employee > unit > company precedence as the punch endpoint.
 * An explicitly selected shift with no working segment is a real day off;
 * lower-priority shifts must never fill that gap. No implicit default. */
export function resolveRecurringShift(date: Date, assignment: Pick<PrimaryAssignment,"id"|"organizationUnitId">, shifts: readonly RecurringShift[], holiday?: HolidayEvidence): RequiredShift {
  if (isExceptionalDay(date,holiday)) return { source:"HOLIDAY", sourceId:null, intervals:[], requiredMinutes:0, issue:null };
  const bounds = getTehranWorkDateBounds(date), t = date.getTime();
  const ranks = ["EMPLOYEE", "UNIT", "COMPANY"] as const;
  const candidates = shifts.filter(s => s.isActive && s.shift.isActive && s.validFrom.getTime() <= t && (s.validTo === null || s.validTo.getTime() >= t));
  for (const rank of ranks) {
    const matches = candidates.filter(s => s.targetType === rank && (rank === "COMPANY" || (rank === "EMPLOYEE" ? s.employeeAssignmentId === assignment.id : s.organizationUnitId === assignment.organizationUnitId)));
    if (matches.length > 1) return invalid("چند شیفت هم‌اولویت برای یک روز وجود دارد");
    if (!matches.length) continue;
    const selected = matches[0];
    const weekday = (date.getUTCDay() + 1) % 7;
    const rows = selected.shift.days.filter(d => d.dayOfWeek === weekday && d.dayType === "NORMAL");
    const segments: Parameters<typeof checked>[2] = [];
    for (const row of rows) {
      if (!row.isWorkingDay) { if (row.requiredMinutes !== 0) return invalid("روز غیرکاری دارای موظفی است"); continue; }
      const a = row.startMinute, b = row.endMinute;
      if (a === null || b === null || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || a > 1439 || b < 0 || b > 1439 || a === b) return invalid("ساعت شروع یا پایان شیفت معتبر نیست");
      const start = bounds.startsAt.getTime() + a * 60000;
      const end = bounds.startsAt.getTime() + (b < a ? b + 1440 : b) * 60000;
      segments.push({ startsAt: new Date(start), endsAt: new Date(end), requiredMinutes: row.requiredMinutes });
    }
    return checked(rank, selected.id, segments, date);
  }
  return none();
}

/** Resolve by origin date, not today's organization. Ended assignments can
 * supply historical evidence, but ambiguous or suspended ones cannot. */
export function resolveRequiredShift(input: { date: Date; schedules: readonly WeeklySchedule[]; assignments: readonly PrimaryAssignment[]; shifts: readonly RecurringShift[]; holidays: readonly HolidayEvidence[]; exceptionalShifts?: readonly ExceptionalShiftEvidence[] }): RequiredShift {
  const { date, schedules, assignments, shifts, holidays } = input;
  const bounds = getTehranWorkDateBounds(date);
  if (holidays.length > 1) return invalid("چند تقویم فعال برای یک تاریخ وجود دارد");
  const exceptions = (input.exceptionalShifts ?? []).filter(e => e.workDate.getTime() === date.getTime() && e.status === "APPROVED");
  if (exceptions.length > 1) return invalid("چند شیفت استثنایی مصوب برای یک تاریخ وجود دارد");
  if (exceptions.length) {
    const e = exceptions[0];
    const relevant = assignments.filter(a=>a.isPrimary && a.assignmentType==="PRIMARY" && a.startDate<e.endsAt && (a.endDate===null || a.endDate>e.startsAt));
    const a = relevant.filter(a => a.id === e.employeeAssignmentId && a.isPrimary && a.assignmentType === "PRIMARY" && a.status !== "SUSPENDED" && a.startDate <= e.startsAt && (a.endDate === null ? a.status !== "ENDED" : a.endDate >= e.endsAt));
    if (relevant.length !== 1 || a.length !== 1 || !isExceptionalDay(date, holidays[0])) return invalid("شیفت استثنایی با انتصاب یا تقویم معتبر همخوان نیست");
    try {
      const segment = exceptionalInterval(e, date);
      return checked("EXCEPTIONAL", e.id, e.mandatory ? [segment] : [], date);
    } catch { return invalid("شواهد شیفت استثنایی نامعتبر است"); }
  }
  if (isExceptionalDay(date, holidays[0])) return { source:"HOLIDAY", sourceId:null, intervals:[], requiredMinutes:0, issue:null };
  const weeks = schedules.filter(s => s.weekStartDate.getTime() === shiftWeekStart(date));
  if (weeks.length > 1) return invalid("چند برنامه هفتگی مصوب وجود دارد");
  if (weeks.length === 1) return checked("WEEKLY", weeks[0].id, weeks[0].segments.filter(s => s.workDate.getTime() === date.getTime()), date);
  const primary = assignments.filter(a => a.isPrimary && a.assignmentType === "PRIMARY" && a.startDate < bounds.endsAt && (a.endDate === null || a.endDate > bounds.startsAt));
  if (primary.length !== 1 || primary[0].status === "SUSPENDED" || (primary[0].status === "ENDED" && primary[0].endDate === null)) return invalid("انتصاب اصلی معتبر و یکتا برای تاریخ کاری مشخص نیست");
  const result = resolveRecurringShift(date, primary[0], shifts, holidays[0]);
  if (result.intervals.some(i => Date.parse(i.startAt) < primary[0].startDate.getTime() || (primary[0].endDate !== null && Date.parse(i.endAt) > primary[0].endDate.getTime()))) return invalid("بازه شیفت خارج از اعتبار انتصاب است");
  return result;
}
