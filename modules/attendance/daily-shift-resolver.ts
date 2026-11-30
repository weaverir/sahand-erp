import type { Prisma } from "@/generated/prisma/client";
import { readRequiredShiftEvidence } from "./required-shift-evidence";
import { resolveRequiredShift, type RequiredShift } from "./required-shift-policy";
import { makeAttendanceShiftSnapshot } from "./attendance-shift-snapshot";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

export class DailyShiftResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DailyShiftResolutionError";
  }
}

/** Resolve check-in origin and a potential new record from trusted evidence
 * in the same write transaction. Existing records keep their original snapshot. Missing shift
 * and genuine day off allow a punch with zero obligation, never auto-OT.
 * Contradictory schedule evidence is not equivalent to an unscheduled day. */
export async function resolveDailyAttendanceShift(
  tx: Prisma.TransactionClient,
  employeeUserId: string,
  assignmentId: string,
  workDate: Date,
  occurredAt: Date,
) {
  const bounds = getTehranWorkDateBounds(workDate);
  if (!Number.isFinite(occurredAt.getTime()) || occurredAt < bounds.startsAt || occurredAt >= bounds.endsAt) {
    throw new DailyShiftResolutionError("تاریخ ثبت ورود با روز کاری تهران همخوان نیست.");
  }
  const previous = new Date(workDate.getTime() - 86400000);
  const evidence = await readRequiredShiftEvidence(tx, employeeUserId, [previous, workDate]);
  // The authenticated assignment was checked before face verification; check
  // again in the transaction to avoid using a now-inactive assignment.
  const assignment = evidence.assignments.find(a => a.id === assignmentId);
  if (!assignment || assignment.status !== "ACTIVE" || assignment.startDate > occurredAt ||
      (assignment.endDate !== null && assignment.endDate <= occurredAt)) {
    throw new DailyShiftResolutionError("انتصاب ثبت تردد دیگر معتبر نیست.");
  }
  const resolve = (date: Date): RequiredShift => resolveRequiredShift({
    ...evidence,
    date,
    holidays: evidence.holidays.filter(h => h.date.getTime() === date.getTime()),
  });
  const previousPlan = resolve(previous);
  const currentPlan = resolve(workDate);
  // Only a real segment crossing the civil-day boundary can claim a new
  // punch for yesterday. Never infer that from a shift's elapsed envelope.
  const priorWeekday = (previous.getUTCDay() + 1) % 7;
  const potentialCarry = evidence.schedules.some(s => s.segments.some(segment =>
    +segment.workDate === +previous && segment.endsAt > bounds.startsAt)) ||
    evidence.shifts.some(s => s.validFrom <= previous && (s.validTo === null || s.validTo >= previous) &&
      s.shift.days.some(day => day.dayOfWeek === priorWeekday && day.dayType === "NORMAL" &&
        day.isWorkingDay && day.startMinute !== null && day.endMinute !== null && day.endMinute < day.startMinute));
  if (previousPlan.issue && potentialCarry) {
    throw new DailyShiftResolutionError("برنامه شیفت شب روز قبل نامعتبر است: " + previousPlan.issue);
  }
  const carries = previousPlan.intervals.some(i => Date.parse(i.startAt) <= +occurredAt && +occurredAt < Date.parse(i.endAt));
  if (carries) {
    // Do not assign a new event to a prior organizational membership or
    // overlap two different origin-day duties. Historical checkout remains
    // independent of the current schedule, through the existing open record.
    const priorBounds = getTehranWorkDateBounds(previous);
    const priorPrimary = evidence.assignments.filter(a => a.isPrimary && a.assignmentType === "PRIMARY" &&
      a.startDate < priorBounds.endsAt && (a.endDate === null || a.endDate > priorBounds.startsAt));
    if (priorPrimary.length !== 1 || priorPrimary[0].id !== assignmentId ||
        previousPlan.intervals.some(i => Date.parse(i.startAt) < +assignment.startDate ||
          (assignment.endDate !== null && Date.parse(i.endAt) > +assignment.endDate))) {
      throw new DailyShiftResolutionError("شیفت شب با انتصاب فعلی کارمند همخوان نیست.");
    }
    if (currentPlan.issue || previousPlan.intervals.some(a => currentPlan.intervals.some(b =>
      Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(b.startAt) < Date.parse(a.endAt)))) {
      throw new DailyShiftResolutionError("برنامه شیفت شب و روز جاری متناقض یا هم‌پوشان است.");
    }
  }
  const origin = carries ? previous : workDate;
  const plan = carries ? previousPlan : currentPlan;
  if (plan.issue || plan.source === "INVALID") {
    throw new DailyShiftResolutionError(plan.issue ?? "برنامه شیفت نامعتبر است.");
  }
  if (plan.source === "EXCEPTIONAL" && !evidence.exceptionalShifts.some(e =>
    e.id === plan.sourceId && e.employeeAssignmentId === assignmentId)) {
    throw new DailyShiftResolutionError("شیفت استثنایی با انتصاب ثبت تردد همخوان نیست.");
  }
  const recurring = plan.source === "EMPLOYEE" || plan.source === "UNIT" || plan.source === "COMPANY";
  const scheduleSource = plan.source === "EXCEPTIONAL" ? "EXCEPTIONAL_SHIFT" as const
    : plan.source === "WEEKLY" ? "APPROVED_WEEKLY_SCHEDULE" as const
    : recurring ? "LEGACY_SHIFT" as const : "NO_SHIFT" as const;
  const snapshot = {
      shiftAssignmentId: recurring ? plan.sourceId : null,
      exceptionalShiftId: plan.source === "EXCEPTIONAL" ? plan.sourceId : null,
      requiredMinutes: plan.requiredMinutes,
      scheduledStartAt: plan.intervals.length ? new Date(plan.intervals[0].startAt) : null,
      scheduledEndAt: plan.intervals.length ? new Date(plan.intervals[plan.intervals.length - 1].endAt) : null,
  };
  try {
    const requiredShiftSnapshot = makeAttendanceShiftSnapshot({ ...snapshot, employeeAssignmentId: assignmentId, workDate: origin }, plan, evidence.schedules, evidence.exceptionalShifts);
    return { workDate: origin, scheduleSource, snapshot, requiredShiftSnapshot };
  } catch {
    throw new DailyShiftResolutionError("شواهد تاریخی شیفت نامعتبر است.");
  }
}
