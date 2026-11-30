import { monthlyEmploymentScope } from "./monthly-employment-scope";
import { reconcileMonthlyBoundary } from "./monthly-boundary-reconciliation";
import { buildMonthlyFinalCandidate } from "./monthly-final-candidate";
import "server-only";

import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { attendanceShiftSnapshotConsistent } from "./attendance-shift-snapshot";
import { attendanceStatusIssue } from "./attendance-status-policy";
import { aggregateMonthlyWork, type MonthlyWorkDay } from "./monthly-work-aggregation";
import { resolveRequiredShift, type RequiredShift } from "./required-shift-policy";
import {classifyDayKind} from "./holiday-work-policy";
import { splitPresenceByTehranDate } from "./holiday-attendance-split";
import { applyApprovedCorrections, type CorrectionRequest } from "./attendance-correction-policy";
import { allocationDayKind } from "./work-allocation-policy";
import { closedPresenceIntervals, overlappingAllocationIds, summarizeClassifiedAllocations, type AllocationRecord } from "./monthly-allocation-policy";
import { calculateAttendance, type AttendancePunch } from "./attendance-calculator";
import { previewDailyDeficits } from "./daily-deficit-policy";
import { buildScheduledOvertimeRow } from "./scheduled-overtime-policy";
import { classifyScheduledPremiumPresence, scheduledPremiumDayKind, type ScheduledPremiumRow } from "./scheduled-premium-policy";

import { previewUnscheduledPremium, type UnscheduledPremiumRow } from "./unscheduled-premium-policy";
import { reconcileScheduledPremium } from "./scheduled-premium-reconciliation";
import { buildSpecialOvertimeEvidence, type SpecialOvertimeRow } from "./special-overtime-evidence";
import { reconcileSpecialDecisions } from "./special-overtime-decision-policy";
import { buildMonthlyReconciliationReview } from "./monthly-reconciliation-review";
import { buildUnifiedMonthlyPreview } from "./monthly-work-unified-preview";
import { buildWorktimeCalendar } from "./worktime-calendar-view";

type Interval = { startAt: string; endAt: string };
type Punch = { eventType: string; occurredAt: Date };

function intervalsFromPunches(punches: Punch[]): { intervals: Interval[]; issues: string[] } {
  const intervals: Interval[] = [];
  const issues: string[] = [];
  let active: Date | null = null;
  let breakStart: Date | null = null;
  for (const punch of [...punches].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    if (punch.eventType === "CHECK_IN") {
      if (active) issues.push("Duplicate CHECK_IN");
      else active = punch.occurredAt;
    } else if (punch.eventType === "BREAK_START") {
      if (!active || breakStart) issues.push("Invalid BREAK_START");
      else {
        if (punch.occurredAt > active) intervals.push({ startAt: active.toISOString(), endAt: punch.occurredAt.toISOString() });
        active = null;
        breakStart = punch.occurredAt;
      }
    } else if (punch.eventType === "BREAK_END") {
      if (!breakStart || active) issues.push("Invalid BREAK_END");
      else { active = punch.occurredAt; breakStart = null; }
    } else if (punch.eventType === "CHECK_OUT" || punch.eventType === "AUTO_CHECK_OUT") {
      if (!active || breakStart) issues.push("Unpaired CHECK_OUT");
      else {
        if (punch.occurredAt > active) intervals.push({ startAt: active.toISOString(), endAt: punch.occurredAt.toISOString() });
        else issues.push("Nonpositive attendance interval");
        active = null;
      }
    }
  }
  if (active || breakStart) issues.push("Unclosed attendance interval");
  return { intervals, issues };
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function tehranDateKey(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
function dateDays(start: Date, end: Date): Date[] {
  const first = new Date(`${tehranDateKey(start)}T00:00:00.000Z`);
  const exclusive = new Date(`${tehranDateKey(end)}T00:00:00.000Z`);
  const result: Date[] = [];
  for (let t = first.getTime(); t < exclusive.getTime(); t += 86400000) {
    result.push(new Date(t));
    if (result.length > 35) throw new Error("Monthly period exceeds 35 days");
  }
  return result;
}

/**
 * Read-only database-backed preview. It deliberately does not modify
 * MonthlyWorkSummary or monthly period state before HR reviews issues.
 * Preview only: unresolved evidence is reported, not a final payroll result.
 */
export async function previewMonthlyWorkFromDatabase(
  periodId: string,
  employeeUserId: string,
  db: Prisma.TransactionClient = prisma,
  asOf?: Date,
) {
  if (!periodId.trim() || !employeeUserId.trim()) throw new Error("Invalid identifiers");
  const period = await db.attendanceMonthlyPeriod.findUnique({
    where: { id: periodId },
    select: { id: true, startsAt: true, endsAt: true, status: true },
  });
  if (!period) throw new Error("Monthly period not found");
  if (period.endsAt <= period.startsAt) throw new Error("Invalid period boundaries");

  const assignments = await db.employeeAssignment.findMany({
    where: { userId: employeeUserId },
    select: { id: true, organizationUnitId: true, isPrimary: true, assignmentType: true, status: true, startDate: true, endDate: true },
  });
  const assignmentIds = assignments.map((a) => a.id);

  // A day can begin before the period's first instant and end inside it.
  // Include a three-day buffer for permitted multi-day attendance.
  const startBuffer = new Date(period.startsAt.getTime() - 3 * 86400000);
  const endBuffer = new Date(period.endsAt.getTime() + 3 * 86400000);
  const [schedules, records, leaves, holidayDays, shifts, exceptionalShifts] = await Promise.all([
    db.employeeShiftSchedule.findMany({
      where: {
        employeeUserId,
        status: "APPROVED",
        weekStartDate: { gte: new Date(Date.UTC(startBuffer.getUTCFullYear(), startBuffer.getUTCMonth(), startBuffer.getUTCDate() - 7)),
                         lte: new Date(Date.UTC(endBuffer.getUTCFullYear(), endBuffer.getUTCMonth(), endBuffer.getUTCDate())) },
      },
      select: {
        id: true, version: true, weekStartDate: true,
        segments: { select: { workDate: true, startsAt: true, endsAt: true, requiredMinutes: true } },
      },
    }),
    db.attendanceRecord.findMany({
      where: {
        employeeAssignmentId: { in: assignmentIds },
        OR: [
          { workDate: { gte: new Date(`${tehranDateKey(startBuffer)}T00:00:00.000Z`), lte: new Date(`${tehranDateKey(endBuffer)}T00:00:00.000Z`) } },
          { firstCheckInAt: { lt: period.endsAt }, lastCheckOutAt: { gt: period.startsAt } },
          { events: { some: { occurredAt: { gte: period.startsAt, lt: period.endsAt } } } },
          { adjustments: { some: { status: { in: ["APPROVED", "PENDING"] }, proposedOccurredAt: { gte: period.startsAt, lt: period.endsAt } } } },
        ],
      },
      select: {
        id: true, employeeAssignmentId: true, workDate: true, status: true, requiredMinutes: true, workAllocation: true, exceptionalShiftId: true, requiredShiftSnapshot: true,
        approvedAt: true, approvedByUserId: true, shiftAssignmentId: true, scheduledStartAt: true, scheduledEndAt: true,
        events: { select: { id: true, eventType: true, occurredAt: true }, orderBy: [{ occurredAt: "asc" }, { id: "asc" }] },
        adjustments: true,
      },
    }),
    db.leaveRequest.findMany({
      where: { employeeUserId, status: "APPROVED", startAt: { lt: endBuffer }, endAt: { gt: startBuffer } },
      select: { startAt: true, endAt: true, earlyReturn: true },
    }),
    db.holidayCalendarDay.findMany({
      where: {
        date: { gte: new Date(`${tehranDateKey(startBuffer)}T00:00:00.000Z`), lte: new Date(`${tehranDateKey(endBuffer)}T00:00:00.000Z`) },
        calendar: { isActive: true },
      },
      select: { date: true, isHoliday: true, isWorkingDayOverride: true },
    }),
    db.shiftAssignment.findMany({
      where: {
        isActive: true, shift: { isActive: true },
        validFrom: { lte: new Date(`${tehranDateKey(endBuffer)}T00:00:00.000Z`) },
        AND: [
          { OR: [{ validTo: null }, { validTo: { gte: new Date(`${tehranDateKey(startBuffer)}T00:00:00.000Z`) } }] },
          { OR: [{ targetType: "EMPLOYEE", employeeAssignmentId: { in: assignmentIds } },
            { targetType: "UNIT", organizationUnitId: { in: [...new Set(assignments.map(a => a.organizationUnitId))] } },
            { targetType: "COMPANY" }] },
        ],
      },
      select: { id: true, targetType: true, employeeAssignmentId: true, organizationUnitId: true, validFrom: true, validTo: true, isActive: true,
        shift: { select: { isActive: true, days: { select: { dayOfWeek: true, dayType: true, isWorkingDay: true, startMinute: true, endMinute: true, requiredMinutes: true } } } } },
    }),
    db.exceptionalShift.findMany({ where: { employeeAssignmentId: { in: assignmentIds }, status:"APPROVED", workDate:{gte:new Date(`${tehranDateKey(startBuffer)}T00:00:00Z`),lte:new Date(`${tehranDateKey(endBuffer)}T00:00:00Z`)} } }),
  ]);

  const byDate = new Map<string, MonthlyWorkDay>();
  for (const date of dateDays(period.startsAt, period.endsAt)) {
    const key = isoDate(date);
    byDate.set(key, { workDate: key, required: [], attendance: [], approvedLeave: [], unresolvedReasons: [] });
  }

  // The new diagnostic uses actual employment dates. Keep the old no-asOf
  // persistence path unchanged until payroll integration is complete.
  const profile=asOf?await db.employeeProfile.findUnique({where:{userId:employeeUserId},select:{hireDate:true,terminationDate:true}}):null;
  if(asOf&&!profile)throw Error("Missing employment evidence");
  const keys=[...byDate.keys()];
  const employment=profile?monthlyEmploymentScope(profile,keys[0],keys[keys.length-1]):null;
  const outsideEmployment=(key:string)=>employment!==null&&!employment.containsOrigin(key);
  const employmentIssue="شواهد حضور، شیفت یا مرخصی خارج از بازه استخدام نیازمند بررسی است";
  const invalidEmploymentPlan=():RequiredShift=>({source:"INVALID",sourceId:null,intervals:[],requiredMinutes:0,issue:employmentIssue});
  // Resolve buffered origin dates as well, for overnight calendar attribution.
  const plans = new Map<string, RequiredShift>();
  for (let t = Date.parse(`${tehranDateKey(startBuffer)}T00:00:00Z`); t <= Date.parse(`${tehranDateKey(endBuffer)}T00:00:00Z`); t += 86400000) {
    const date = new Date(t), key = isoDate(date);
    if(outsideEmployment(key)) {
      // A published positive segment or approved exception is a contradiction,
      // not evidence that a former/not-yet-hired employee owes work.
      const explicit=schedules.some(s=>s.segments.some(seg=>isoDate(seg.workDate)===key&&seg.requiredMinutes!==0))||exceptionalShifts.some(e=>isoDate(e.workDate)===key);
      plans.set(key,explicit?invalidEmploymentPlan():{source:"NONE",sourceId:null,intervals:[],requiredMinutes:0,issue:null});
      continue;
    }
    const plan=resolveRequiredShift({ date, schedules, assignments, shifts, exceptionalShifts, holidays: holidayDays.filter(h => isoDate(h.date) === key) });
    // No employment policy for an overnight shift after termination has been
    // authorized. Report the contradiction rather than truncate or pay it.
    plans.set(key,employment&&plan.intervals.some(i=>Date.parse(i.startAt)<employment.startsAt||Date.parse(i.endAt)>employment.endsAt)?invalidEmploymentPlan():plan);
  }
  // Adjacent origin days can overlap when a shift crosses midnight.
  const scheduledOverlaps = overlappingAllocationIds([...plans].map(([id, plan]) => ({ id, intervals: plan.intervals })));
  for (const key of scheduledOverlaps) {
    plans.set(key, { source: "INVALID", sourceId: null, intervals: [], requiredMinutes: 0, issue: "تداخل شیفت‌های دو تاریخ کاری" });
  }
  for (const [key, plan] of plans) {
    const day = byDate.get(key);
    if (plan.issue && day) day.unresolvedReasons!.push(plan.issue);
    if (day) day.required.push(...plan.intervals);
    for (const [calendarDate, pieces] of splitPresenceByTehranDate(plan.intervals)) {
      const target = byDate.get(calendarDate);
      if (target) (target.holidayScheduled ??= []).push(...pieces);
    }
  }

  // Resolve approved corrections for both scheduled and unscheduled records.
  // Detect cross-assignment overlaps before transferring any classified minutes.
  const effective = new Map<string, AttendancePunch[]>();
  const ranges: Array<{ id: string; intervals: Interval[] }> = [];
  const allocationRecords: AllocationRecord[] = [];
  const inconsistentSnapshots = new Set<string>();
  for (const record of records) {
    const key = isoDate(record.workDate);
    if(outsideEmployment(key)) {
      inconsistentSnapshots.add(record.id);
      byDate.get(key)?.unresolvedReasons!.push(employmentIssue);
    }
    if (!attendanceShiftSnapshotConsistent(record.requiredShiftSnapshot, record, plans.get(key), schedules, exceptionalShifts)) {
      inconsistentSnapshots.add(record.id);
      // Do not reinterpret a captured schedule using a different live plan.
      byDate.get(key)?.unresolvedReasons!.push("شواهد تاریخی شیفت با برنامه معتبر فعلی همخوان نیست؛ بررسی لازم است");
    }
    let punches: AttendancePunch[];
    try {
      const adjustments: CorrectionRequest[] = record.adjustments.map(a => ({ ...a, status: a.status === "CANCELLED" ? "REJECTED" : a.status }));
      punches = applyApprovedCorrections({ events: record.events, adjustments }).map(e => ({ type: e.eventType, occurredAt: e.occurredAt }));
      const intervals = closedPresenceIntervals(punches);
      if (intervals.some(i => Date.parse(i.endAt) - Date.parse(i.startAt) > 2 * 86400000)) throw new Error("Invalid attendance interval length");
      if(employment&&(intervals.some(i=>Date.parse(i.startAt)<employment.startsAt||Date.parse(i.endAt)>employment.endsAt)||punches.some(p=>{
        const at=+new Date(p.occurredAt);return at<employment.startsAt||at>employment.endsAt||(at===employment.endsAt&&p.type!=="CHECK_OUT");
      }))) {
        inconsistentSnapshots.add(record.id);
        byDate.get(key)?.unresolvedReasons!.push(employmentIssue);
      }
      ranges.push({ id: record.id, intervals });
      effective.set(record.id, punches);
    } catch {
      const target = byDate.get(key) ?? [...record.events].map(e => byDate.get(tehranDateKey(e.occurredAt))).find(Boolean);
      if (target) target.unresolvedReasons!.push("اصلاحات تردد نامعتبر است");
      continue;
    }
    if (record.requiredMinutes === 0 && !punches.length && !record.adjustments.length) {
      byDate.get(key)?.unresolvedReasons!.push("رکورد بدون شیفت فاقد تردد معتبر است");
    }
    if (record.requiredMinutes === 0 && (punches.length || record.adjustments.length)) {
      const intervals = ranges.find(r => r.id === record.id)?.intervals ?? [];
      const presenceDates = splitPresenceByTehranDate(intervals, true);
      allocationRecords.push({ id: record.id, workDate: key, status: record.status, approvedAt: record.approvedAt,
        approvedByUserId: record.approvedByUserId, workAllocation: record.workAllocation, punches,
        hasPendingCorrection: record.adjustments.some(a => a.status === "PENDING"),
        scheduleConsistent: !inconsistentSnapshots.has(record.id) && (plans.get(key)?.source === "EXCEPTIONAL" ? record.exceptionalShiftId === plans.get(key)?.sourceId : !record.exceptionalShiftId) && ![...plans].some(([date, plan]) => (date === key && (plan.requiredMinutes > 0 || plan.issue !== null)) ||
          intervals.some(i => plan.intervals.some(seg => Date.parse(i.startAt) < Date.parse(seg.endAt) && Date.parse(i.endAt) > Date.parse(seg.startAt))) ||
          (plan.issue !== null && presenceDates.has(date))) });
    }
  }
  const noShiftDates = new Set<string>();
  for (const record of records.filter(r => r.requiredMinutes === 0)) {
    noShiftDates.add(isoDate(record.workDate));
    const intervals = ranges.find(r => r.id === record.id)?.intervals ?? [];
    for (const date of splitPresenceByTehranDate(intervals, true).keys()) noShiftDates.add(date);
    // Open or malformed presence is not evidence of an approved shift either.
    if (!intervals.length) for (const punch of effective.get(record.id) ?? []) noShiftDates.add(tehranDateKey(new Date(punch.occurredAt)));
  }

  // A missing schedule is not a fictional eight-hour obligation. Report
  // missing evidence on ordinary days without a recorded zero-shift session.
  const holidayByDate = new Map(holidayDays.map((h) => [isoDate(h.date), h]));
  for (const day of byDate.values()) {
    const holiday = holidayByDate.get(day.workDate);
    day.dayKind = holiday?.isHoliday ? "OFFICIAL_HOLIDAY" : classifyDayKind({workDate:day.workDate,isHoliday:holiday?.isHoliday ?? false,isWorkingDayOverride:holiday?.isWorkingDayOverride ?? null});
    if (!outsideEmployment(day.workDate) && plans.get(day.workDate)?.source === "NONE" && !noShiftDates.has(day.workDate) && day.dayKind === "REGULAR" && holiday?.isWorkingDayOverride !== false) {
      day.unresolvedReasons!.push("منبع شیفت معتبر برای این روز یافت نشد؛ موظفی فرضی محاسبه نشده است");
    }
  }

  const overlappingIds = overlappingAllocationIds(ranges);
  const classifyAllocationDate = (record: AllocationRecord, date: string) => {
      const matches = holidayDays.filter(h => isoDate(h.date) === date);
      if (matches.length > 1) throw new Error("برای یک تاریخ چند تقویم فعال وجود دارد");
      // Buffer includes adjacent dates; do not invent a classification outside the evidence range.
      if (date < tehranDateKey(startBuffer) || date > tehranDateKey(endBuffer)) throw new Error("تاریخ حضور خارج از محدوده بررسی است");
      const d = new Date(`${date}T00:00:00.000Z`);
      const week = isoDate(new Date(d.getTime() - ((d.getUTCDay() + 1) % 7) * 86400000));
      const approved = schedules.filter(s => isoDate(s.weekStartDate) === week);
      if (approved.length > 1) throw new Error("چند برنامه هفتگی مصوب وجود دارد");
      const rest = approved.length === 1 && !approved[0].segments.some(seg => isoDate(seg.workDate) === date && seg.requiredMinutes > 0);
      const source = records.find(r => r.id === record.id);
      return allocationDayKind(date, matches[0]?.isHoliday ?? false, rest || matches[0]?.isWorkingDayOverride === false || (!!source?.shiftAssignmentId && date === record.workDate));
  };
  const classified = summarizeClassifiedAllocations({ records: allocationRecords, periodDates: new Set(byDate.keys()), overlappingIds, classify: classifyAllocationDate });
  for (const issue of classified.issues) byDate.get(issue.workDate)?.unresolvedReasons!.push(issue.reason);

  const premiumEvidence = new Map<string, { paidPresence: Interval[]; netWork: Interval[]; required: Interval[] }>();
  // Parse buffered records as well: a shift beginning on the previous
  // month's last day can contribute holiday presence inside this month.
  // Keep origin-date worked-minute attribution unchanged.
  for (const record of records) {
    const key = isoDate(record.workDate);
    const day = byDate.get(key);
    // Classified zero-shift work is accounted for only in its own buckets.
    if (record.requiredMinutes === 0 || !effective.has(record.id)) continue;
    const punches = effective.get(record.id)!;
    const parsed = intervalsFromPunches(punches.map(p => ({ eventType: p.type, occurredAt: new Date(p.occurredAt) })));
    const calculation = calculateAttendance({ punches, requiredMinutes: record.requiredMinutes });
    const calendarPieces = splitPresenceByTehranDate(calculation.presenceIntervals, true);
    const firstInPeriod = [...calendarPieces.keys()].find((date) => byDate.has(date));
    const issueDay = day ?? (firstInPeriod ? byDate.get(firstInPeriod) : undefined) ?? punches.map(p => byDate.get(tehranDateKey(new Date(p.occurredAt)))).find(Boolean);
    if (!issueDay) continue;
    if (inconsistentSnapshots.has(record.id)) {
      if (!day) issueDay.unresolvedReasons!.push("شواهد تاریخی شیفت شب با برنامه معتبر فعلی همخوان نیست");
      continue;
    }
    const plan = plans.get(key);
    if (!plan || plan.issue || plan.requiredMinutes !== record.requiredMinutes ||
      (plan.source === "EXCEPTIONAL" ? plan.sourceId !== record.exceptionalShiftId : plan.source !== "WEEKLY" && plan.sourceId !== record.shiftAssignmentId) ||
      ((record.scheduledStartAt || record.scheduledEndAt) &&
        (record.scheduledStartAt?.toISOString() !== plan.intervals[0]?.startAt || record.scheduledEndAt?.toISOString() !== plan.intervals.at(-1)?.endAt))) {
      issueDay.unresolvedReasons!.push("موظفی یا منبع شیفت ثبت‌شده با برنامه معتبر فعلی همخوان نیست");
      continue;
    }
    if (overlappingIds.has(record.id)) { issueDay.unresolvedReasons!.push("تداخل حضور بین چند رکورد کارمند"); continue; }
    const statusIssue = attendanceStatusIssue(record.status);
    if (statusIssue) issueDay.unresolvedReasons!.push(statusIssue);
    if (record.adjustments.some((a) => a.status === "PENDING")) {
      issueDay.unresolvedReasons!.push("Pending attendance correction");
    }
    if (!calculation.isComplete || calculation.requiresReview) { issueDay.unresolvedReasons!.push(...(calculation.warnings.length ? calculation.warnings : ["تردد کامل نیست"])); continue; }
    if (day) day.attendance.push(...calculation.presenceIntervals);
    for (const [calendarDate, pieces] of calendarPieces) {
      const target = byDate.get(calendarDate);
      if (target) (target.holidayAttendance ??= []).push(...pieces);
    }
    for (const [calendarDate, pieces] of splitPresenceByTehranDate(parsed.intervals, true)) {
      const target = byDate.get(calendarDate);
      if (target) (target.nightAttendance ??= []).push(...pieces);
    }
    issueDay.unresolvedReasons!.push(...parsed.issues);
    if (asOf && !statusIssue && !record.adjustments.some(a => a.status === "PENDING") && !parsed.issues.length) {
      premiumEvidence.set(record.id, { paidPresence: calculation.presenceIntervals, netWork: parsed.intervals, required: plan.intervals });
    }
  }

  // A still-approved leave containing a check-in was not shortened. This also
  // catches old/closed-period conflicts and manual corrections without guessing a refund.
  for (const punches of effective.values()) {
    for (const punch of punches) {
      if (punch.type !== "CHECK_IN") continue;
      const instant = new Date(punch.occurredAt);
      if (leaves.some(leave => leave.startAt <= instant && instant < leave.endAt)) {
        byDate.get(tehranDateKey(instant))?.unresolvedReasons!.push("ورود در بازه مرخصی تأییدشده؛ نیازمند تعیین تکلیف بازگشت");
      }
    }
  }

  // Leave may span several work dates. Clip it to each day's approved
  // scheduled segments; overlap is resolved by calculateDailyWork.
  for (const day of byDate.values()) {
    for (const leave of leaves) {
      if(employment&&(+leave.startAt<employment.startsAt||+leave.endAt>employment.endsAt)) {
        const start=Date.parse(`${day.workDate}T00:00:00+03:30`),end=start+86400000;
        if(Math.max(start,+leave.startAt)<Math.min(end,+leave.endAt))day.unresolvedReasons!.push(employmentIssue);
      }
      for (const segment of day.required) {
        const start = Math.max(new Date(segment.startAt).getTime(), leave.startAt.getTime());
        const end = Math.min(new Date(segment.endAt).getTime(), leave.endAt.getTime());
        if (start < end && leave.earlyReturn && typeof leave.earlyReturn === "object" && !Array.isArray(leave.earlyReturn) && leave.earlyReturn.status === "REVIEW_REQUIRED") day.unresolvedReasons!.push("بازگشت زودهنگام مرخصی نیازمند بررسی است");
        if (start < end) day.approvedLeave.push({ startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() });
      }
    }
  }

  // Explicit empty arrays prevent fallback to origin-day attendance on days
  // with no calendar-day presence, avoiding double counting overnight work.
  for (const day of byDate.values()) {
    day.holidayAttendance ??= [];
    day.holidayScheduled ??= [];
    day.nightAttendance ??= [];
  }
  const totals = aggregateMonthlyWork([...byDate.values()], true);
  const scheduleEvidence = [...byDate.keys()].map(workDate => {
    const plan = plans.get(workDate)!;
    return { workDate, source: plan.source, sourceId: plan.sourceId, requiredMinutes: plan.requiredMinutes, issue: plan.issue };
  });
  const basePreview = { periodId, employeeUserId, periodStatus: period.status, totals, classifiedAllocation: classified.allocation, scheduleEvidence };
  // Only the explicit read-only diagnostic caller requests the new report.
  // The internal persistence path retains its previous result and behavior.
  if (!asOf) return basePreview;
  // A new check-in after midnight may belong to a different origin date.
  // Do not silently redistribute it or label the overlapping duty as absence.
  // This is diagnostic only; keep existing totals and persisted snapshots intact.
  const presenceByRecord = new Map(ranges.map(r => [r.id, r.intervals]));
  const deficitDays = [...byDate.values()].map(day => {
    const reasons = [...(day.unresolvedReasons ?? [])];
    const overlapsDuty = (start: number, end: number) => day.required.some(seg =>
      start < Date.parse(seg.endAt) && end > Date.parse(seg.startAt));
    const crossOrigin = records.some(record => {
      if (isoDate(record.workDate) === day.workDate) return false;
      const presence = presenceByRecord.get(record.id) ?? [];
      if (presence.some(i => overlapsDuty(Date.parse(i.startAt), Date.parse(i.endAt)))) return true;
      // Incomplete/invalid streams may not have a closed presence interval.
      const resolved = effective.get(record.id);
      const punches = resolved ?? record.events.map(e => ({ type: e.eventType, occurredAt: e.occurredAt }));
      // Endpoints of complete, clean sessions may touch a different shift
      // without overlapping it. Only uncertain streams need the point check.
      if (resolved && Number.isInteger(record.requiredMinutes) && record.requiredMinutes >= 0 && record.requiredMinutes <= 1440) {
        const calculation = calculateAttendance({ punches: resolved, requiredMinutes: record.requiredMinutes });
        if (calculation.isComplete && !calculation.requiresReview && !record.adjustments.some(a => a.status === "PENDING")) return false;
      }
      return punches.some(punch => {
        const at = new Date(punch.occurredAt).getTime();
        return overlapsDuty(at, at + 1);
      });
    });
    if (crossOrigin) reasons.push("تردد متعلق به تاریخ کاری دیگر با این شیفت هم‌پوشانی دارد؛ انتساب نیازمند بررسی است");
    // Do not offset duty with special-day or other-period hours until their
    // compensation policy is approved. Use actual civil dates, not just origin.
    // Presence conflicting with an approved leave outside the duty is also
    // uncertain; the older coverage diagnostic only sees clipped leave.
    if (day.attendance.some(i => leaves.some(l =>
      Date.parse(i.startAt) < l.endAt.getTime() && Date.parse(i.endAt) > l.startAt.getTime()))) {
      reasons.push("هم‌پوشانی حضور و مرخصی تأییدشده نیازمند تطبیق است");
    }
    if ([...plans].some(([date, plan]) => date !== day.workDate && plan.intervals.some(seg =>
      day.attendance.some(i => Date.parse(i.startAt) < Date.parse(seg.endAt) && Date.parse(i.endAt) > Date.parse(seg.startAt))))) {
      reasons.push("حضور این تاریخ کاری با موظفی تاریخ کاری دیگر هم‌پوشانی دارد؛ جبران نیازمند بررسی است");
    }
    const ordinaryDate = (date: string) => {
      const plan = plans.get(date), holiday = holidayByDate.get(date);
      return byDate.has(date) && plan && !plan.issue && plan.requiredMinutes > 0 &&
        plan.source !== "EXCEPTIONAL" && !holiday?.isHoliday && holiday?.isWorkingDayOverride !== false &&
        new Date(`${date}T00:00:00Z`).getUTCDay() !== 5;
    };
    const compensationAttendance = ordinaryDate(day.workDate) && !reasons.length
      ? [...splitPresenceByTehranDate(day.attendance, true)].flatMap(([date, pieces]) => ordinaryDate(date) ? pieces.flatMap(i => {
        const start = Math.max(Date.parse(i.startAt), period.startsAt.getTime());
        const end = Math.min(Date.parse(i.endAt), period.endsAt.getTime());
        return start < end ? [{ startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() }] : [];
      }) : [])
      : [];
    return { ...day, unresolvedReasons: reasons, compensationAttendance };
  });
  const deficitPreview = previewDailyDeficits(deficitDays, asOf);
  // Read existing immutable decisions once, inside the caller's snapshot.
  // Date scope also detects a historical decision linked to the wrong period.
  const decisions = await db.scheduledOvertimeDecision.findMany({where:{employeeUserId,
    workDate:{in:[...byDate.keys()].map(d=>new Date(`${d}T00:00:00Z`))}},orderBy:[{workDate:"asc"},{periodRevision:"asc"}],select:{
    id:true,previousDecisionId:true,periodId:true,employeeUserId:true,workDate:true,schemaVersion:true,evidenceKey:true,candidateMilliseconds:true,
    compensatedMilliseconds:true,excludedMilliseconds:true,approvedMinutes:true,rejectedMilliseconds:true,status:true,
    reviewerUserId:true,reason:true,decidedAt:true,periodRevision:true,
  }});
  const decisionDates = new Set(decisions.map(d => isoDate(d.workDate)));
  const scheduledOvertimePreview = { schemaVersion: 1 as const, previewOnly: true as const,
    rows: deficitDays.map((day, index) => {
      const plan = plans.get(day.workDate)!;
      return buildScheduledOvertimeRow({ scope: { periodId, employeeUserId, workDate: day.workDate }, day,
        row: deficitPreview.rows[index], source: { source: plan.source, sourceId: plan.sourceId,
          version: plan.source === "WEEKLY" ? schedules.find(s => s.id === plan.sourceId)?.version ?? null : null },
        records: records.filter(r => isoDate(r.workDate) === day.workDate && r.requiredMinutes > 0).map(r => ({
          id: r.id, employeeAssignmentId: r.employeeAssignmentId, status: r.status,
        })), periodStartsAt: period.startsAt, periodEndsAt: period.endsAt, hasDecisionHistory: decisionDates.has(day.workDate) });
    }) };
  // A separate, exact civil-date diagnostic. Do not combine with the zero-duty
  // allocations or the legacy totals: they are different representations.
  const scheduledPremiumRows: ScheduledPremiumRow[] = [];
  const now = asOf.getTime();
  const inPeriod = (at: number) => at >= +period.startsAt && at < +period.endsAt;
  const intersects = (a: Interval, b: Interval) => Date.parse(a.startAt) < Date.parse(b.endAt) && Date.parse(a.endAt) > Date.parse(b.startAt);
  const classifyScheduledDate = (date:string) => {
          const matches = holidayDays.filter(h => isoDate(h.date) === date);
          const plan = plans.get(date), holiday = matches[0];
          if (!plan || plan.issue || matches.length > 1) throw new Error("Unresolved calendar evidence");
          const explicitRest = holiday?.isWorkingDayOverride === false || (plan.source !== "NONE" && plan.source !== "HOLIDAY" && plan.requiredMinutes === 0);
          return scheduledPremiumDayKind(date,{isHoliday:holiday?.isHoliday ?? false,explicitRest,scheduleKnown:plan.source !== "NONE"});
        };
  for (const record of records) {
    if (record.requiredMinutes === 0) continue;
    const workDate = isoDate(record.workDate);
    const presence = presenceByRecord.get(record.id) ?? [];
    const punches = effective.get(record.id) ?? [];
    if (!byDate.has(workDate) && !presence.some(i => Date.parse(i.startAt) < +period.endsAt && Date.parse(i.endAt) > +period.startsAt) &&
        !punches.some(p => inPeriod(new Date(p.occurredAt).getTime())) && !record.events.some(e => inPeriod(+e.occurredAt)) &&
        !record.adjustments.some(a => a.status === "APPROVED" && a.proposedOccurredAt && inPeriod(+a.proposedOccurredAt))) continue;
    const base = { recordId: record.id, workDate };
    const evidence = premiumEvidence.get(record.id);
    const origin = deficitPreview.rows.find(r => r.workDate === workDate);
    if (!evidence || origin?.status === "REVIEW_REQUIRED" ||
        presence.some(i => leaves.some(l => Date.parse(i.startAt) < +l.endAt && Date.parse(i.endAt) > +l.startAt)) ||
        [...plans].some(([date,plan]) => date !== workDate && plan.intervals.some(seg => presence.some(i => intersects(i,seg))))) {
      scheduledPremiumRows.push({...base,status:"REVIEW_REQUIRED",reasons:["شواهد تردد، شیفت یا مرخصی برای تفکیک ساعات نیازمند بررسی است"],slices:null});
      continue;
    }
    if (origin?.status === "NOT_ELAPSED" || [...evidence.required,...evidence.paidPresence].some(i => Date.parse(i.endAt) > now)) {
      scheduledPremiumRows.push({...base,status:"NOT_ELAPSED",reasons:[],slices:null});
      continue;
    }
    try {
      const slices = classifyScheduledPremiumPresence({ ...evidence, periodStartsAt:period.startsAt,periodEndsAt:period.endsAt,
        classify: classifyScheduledDate });
      scheduledPremiumRows.push({...base,status:"CALCULATED",reasons:[],slices});
    } catch {
      scheduledPremiumRows.push({...base,status:"REVIEW_REQUIRED",reasons:["تقویم یا بازه‌های کارکرد برای تفکیک ساعات معتبر نیست"],slices:null});
    }
  }
  const scheduledPremiumPreview = {schemaVersion:1 as const,previewOnly:true as const,rows:scheduledPremiumRows};
  // Zero-duty presence is a distinct diagnostic, never a second allocation.
  const unscheduledPremiumRows: UnscheduledPremiumRow[] = [];
  for (const record of records.filter(r => r.requiredMinutes === 0)) {
    const workDate = isoDate(record.workDate);
    const presence = presenceByRecord.get(record.id) ?? [];
    const punches = effective.get(record.id) ?? [];
    if (!byDate.has(workDate) && !presence.some(i => Date.parse(i.startAt) < +period.endsAt && Date.parse(i.endAt) > +period.startsAt) &&
        !punches.some(p => inPeriod(new Date(p.occurredAt).getTime())) && !record.events.some(e => inPeriod(+e.occurredAt)) &&
        !record.adjustments.some(a => a.status === "APPROVED" && a.proposedOccurredAt && inPeriod(+a.proposedOccurredAt))) continue;
    const allocationRecord = allocationRecords.find(r => r.id === record.id);
    const parsed = intervalsFromPunches(punches.map(p => ({eventType:p.type,occurredAt:new Date(p.occurredAt)})));
    if (!allocationRecord || parsed.issues.length) {
      unscheduledPremiumRows.push({recordId:record.id,workDate,status:"REVIEW_REQUIRED",reasons:["تردد بدون شیفت ناقص یا نامعتبر است"],slices:null});
      continue;
    }
    unscheduledPremiumRows.push(previewUnscheduledPremium({record:allocationRecord,employeeUserId,netWork:parsed.intervals,
      periodStartsAt:period.startsAt,periodEndsAt:period.endsAt,asOf,
      classify:date=>classifyAllocationDate(allocationRecord,date),
      hasConflict:overlappingIds.has(record.id) || presence.some(i=>leaves.some(l=>Date.parse(i.startAt)<+l.endAt && Date.parse(i.endAt)>+l.startAt)),
    }));
  }
  const unscheduledPremiumPreview = {schemaVersion:1 as const,previewOnly:true as const,rows:unscheduledPremiumRows};

  const scheduledOvertimeReconciliation = reconcileScheduledPremium({periodId,employeeUserId,periodDates:new Set(byDate.keys()),
    deficits:deficitPreview.rows,candidates:scheduledOvertimePreview.rows,premiumRows:scheduledPremiumRows,decisions});
  // Evidence for special-day surplus only; do not create a second ordinary
  // decision or reinterpret existing zero-duty quantity allocations.
  const specialDecisions = await db.specialOvertimeDecision.findMany({where:{periodId,employeeUserId}});
  const specialRows: SpecialOvertimeRow[] = scheduledPremiumRows.map(row => {
    const record = records.find(r => r.id === row.recordId);
    const plan = plans.get(row.workDate), evidence = premiumEvidence.get(row.recordId);
    if (!record || !plan || !evidence || row.status !== "CALCULATED") return {
      recordId:row.recordId,workDate:row.workDate,status:row.status === "NOT_ELAPSED" ? "NOT_ELAPSED" : "REVIEW_REQUIRED",evidence:null,
    };
    return buildSpecialOvertimeEvidence({scope:{periodId,employeeUserId,recordId:record.id,employeeAssignmentId:record.employeeAssignmentId,workDate:row.workDate},
      source:{source:plan.source,sourceId:plan.sourceId,version:plan.source === "WEEKLY" ? schedules.find(s => s.id === plan.sourceId)?.version ?? null : null},
      recordStatus:record.status,row,...evidence,periodStartsAt:period.startsAt,periodEndsAt:period.endsAt,originInPeriod:byDate.has(row.workDate),allowIncomingCarry:true,
      historicalCivilDates:new Set(specialDecisions.filter(d=>d.recordId===record.id&&isoDate(d.workDate)===row.workDate).map(d=>isoDate(d.civilDate))),
      hasConflict:records.filter(r => isoDate(r.workDate) === row.workDate).length !== 1 || scheduledOvertimeReconciliation.rows.some(r => r.workDate === row.workDate && (r.status === "STALE" || r.status === "REVIEW_REQUIRED")),
    });
  });
  const specialOvertimeEvidencePreview = {schemaVersion:1 as const,previewOnly:true as const,rows:specialRows};
  const specialDecisionRows = reconcileSpecialDecisions(periodId,employeeUserId,specialRows,specialDecisions);
  const specialOvertimeDecisionPreview = {schemaVersion:1 as const,previewOnly:true as const,rows:specialDecisionRows};
  // Keep raw evidence intact for the protected decision API. Only undecided
  // capacity enters the pending sum; stale decisions are issues, never awards.
  const pendingSpecialRows: SpecialOvertimeRow[] = specialRows.map(row=>row.status!=="EVIDENCE_READY"?row:{...row,
    evidence:(row.evidence??[]).filter(e=>specialDecisionRows.some(d=>d.recordId===row.recordId&&d.civilDate===e.civilDate&&d.state==="UNDECIDED"))});
  for(const d of specialDecisionRows.filter(d=>d.state==="STALE"))pendingSpecialRows.push({recordId:d.recordId,workDate:d.workDate,status:"REVIEW_REQUIRED",evidence:null});
  const reconciliationReview = buildMonthlyReconciliationReview({periodStartsAt:period.startsAt,periodEndsAt:period.endsAt,asOf,
    records:records.map(record=>({recordId:record.id,workDate:isoDate(record.workDate),presence:presenceByRecord.get(record.id)??[],
      pendingCorrection:record.adjustments.some(a=>a.status==="PENDING"),
      relevant:byDate.has(isoDate(record.workDate)) || scheduledPremiumRows.some(r=>r.recordId===record.id) || unscheduledPremiumRows.some(r=>r.recordId===record.id) ||
        record.adjustments.some(a=>a.status==="PENDING" && a.proposedOccurredAt && inPeriod(+a.proposedOccurredAt)),
    })),leaves:leaves.map(l=>({startAt:l.startAt,endAt:l.endAt,returnNeedsReview:!!(l.earlyReturn && typeof l.earlyReturn==="object" && !Array.isArray(l.earlyReturn) && l.earlyReturn.status==="REVIEW_REQUIRED")})),
    deficits:deficitPreview.rows,scheduled:scheduledPremiumRows,ordinary:scheduledOvertimeReconciliation.rows,unscheduled:unscheduledPremiumRows,special:pendingSpecialRows,
  });
  let unifiedWorkPreview: ReturnType<typeof buildUnifiedMonthlyPreview> | null = null;
  try {
    unifiedWorkPreview = buildUnifiedMonthlyPreview({asOf,periodEndsAt:period.endsAt,deficits:deficitPreview.rows,
      scheduled:scheduledPremiumRows,unscheduled:unscheduledPremiumRows,ordinary:scheduledOvertimeReconciliation.rows,special:pendingSpecialRows.filter((r,i,a)=>a.findIndex(v=>v.recordId===r.recordId)===i).map(r=>r.status==="EVIDENCE_READY"&&!r.evidence?.length?{...r,status:"NO_CANDIDATE" as const}:r),review:reconciliationReview});
  } catch (error) {
    console.error("unified monthly preview rejected inconsistent evidence",error);
  }
  let boundary: ReturnType<typeof reconcileMonthlyBoundary> | null = null;
  if(unifiedWorkPreview)try{boundary=reconcileMonthlyBoundary({startsAt:period.startsAt,endsAt:period.endsAt,dates:new Set(byDate.keys()),deficits:deficitPreview.rows,scheduled:scheduledPremiumRows,evidence:premiumEvidence});}catch(error){console.error("boundary evidence rejected",error);}
  // Outgoing surplus is never credited to the origin month. Rebuild the receiving
  // period evidence independently and accept only exact, current immutable decisions.
  const outgoingProof: ReturnType<typeof reconcileSpecialDecisions> = [];
  if(boundary?.verified && boundary.outgoingOutside){
    const adjacent = await db.attendanceMonthlyPeriod.findMany({where:{startsAt:period.endsAt},select:{id:true,startsAt:true,endsAt:true}});
    if(adjacent.length===1){
      const next=adjacent[0];
      const saved=await db.specialOvertimeDecision.findMany({where:{periodId:next.id,employeeUserId}});
      const outgoing:SpecialOvertimeRow[]=[];
      for(const row of scheduledPremiumRows.filter(r=>byDate.has(r.workDate)&&r.status==="CALCULATED")){
        const record=records.find(r=>r.id===row.recordId),plan=plans.get(row.workDate),evidence=premiumEvidence.get(row.recordId);
        if(!record||!plan||!evidence||!evidence.paidPresence.some(i=>Date.parse(i.endAt)>+next.startsAt&&Date.parse(i.startAt)<+next.endsAt))continue;
        try{
          const slices=classifyScheduledPremiumPresence({...evidence,periodStartsAt:next.startsAt,periodEndsAt:next.endsAt,classify:classifyScheduledDate});
          outgoing.push(buildSpecialOvertimeEvidence({scope:{periodId:next.id,employeeUserId,recordId:record.id,employeeAssignmentId:record.employeeAssignmentId,workDate:row.workDate},source:{source:plan.source,sourceId:plan.sourceId,version:plan.source==="WEEKLY"?schedules.find(s=>s.id===plan.sourceId)?.version??null:null},recordStatus:record.status,row:{...row,slices},...evidence,periodStartsAt:next.startsAt,periodEndsAt:next.endsAt,originInPeriod:false,allowIncomingCarry:true,hasConflict:records.filter(r=>isoDate(r.workDate)===row.workDate).length!==1,historicalCivilDates:new Set(saved.filter(d=>d.recordId===record.id).map(d=>isoDate(d.civilDate)))}));
        }catch{/* missing adjacent calendar evidence stays unresolved */}
      }
      const relevant=saved.filter(d=>outgoing.some(r=>r.recordId===d.recordId));
      const proof=reconcileSpecialDecisions(next.id,employeeUserId,outgoing,relevant);
      for(const r of proof)if(r.state==="RECORDED"&&r.evidence&&r.decision&&+r.decision.decidedAt<=+asOf)outgoingProof.push(r);
      const resolved=outgoingProof.reduce((n,r)=>n+(r.evidence?.candidateMilliseconds??0),0);
      if(resolved<=boundary.outgoingOutside&&resolved>0)boundary.outgoingResolved=resolved;
    }
  }
  let finalCandidate: ReturnType<typeof buildMonthlyFinalCandidate> | null = null;
  if (unifiedWorkPreview && boundary) {
    try { finalCandidate = buildMonthlyFinalCandidate(unifiedWorkPreview, specialDecisionRows, boundary,[...byDate.keys()][0]); }
    catch (error) { console.error("monthly final candidate rejected inconsistent evidence", error); }
  }
  // Only the HR preview contains this historical review basis; the personal
  // route projects its explicit aggregate/clock fields and never returns it.
  const reviewRecordStates = records.filter(r=>byDate.has(isoDate(r.workDate)) || scheduledPremiumRows.some(x=>x.recordId===r.id) || unscheduledPremiumRows.some(x=>x.recordId===r.id))
    .map(r=>({id:r.id,status:r.status,approvedAt:r.approvedAt?.toISOString()??null,approvedByUserId:r.approvedByUserId??null})).sort((a,b)=>a.id.localeCompare(b.id));
  const reviewIds = new Set(reviewRecordStates.map(r=>r.id));
  const reviewDates = new Set([...byDate.keys(), ...records.filter(r=>reviewIds.has(r.id)).map(r=>isoDate(r.workDate))]);
  const reviewExactEvidence = {
    ...(employment?.boundary?{employment:employment.evidence}:{}),
    ...(outgoingProof.length?{outgoingProof}:{}),
    days: deficitDays,
    plans: [...reviewDates].sort().map(workDate=>({workDate,plan:plans.get(workDate)??null,
      weeklyVersion:plans.get(workDate)?.source==="WEEKLY"?schedules.find(s=>s.id===plans.get(workDate)?.sourceId)?.version??null:null})),
    records: records.filter(r=>reviewIds.has(r.id)).sort((a,b)=>a.id.localeCompare(b.id)).map(r=>({
      id:r.id,employeeAssignmentId:r.employeeAssignmentId,workDate:r.workDate,requiredShiftSnapshot:r.requiredShiftSnapshot??null,
      workAllocation:r.workAllocation??null,events:r.events,adjustments:r.adjustments.map(a=>({id:a.id,status:a.status,attendanceEventId:a.attendanceEventId,proposedOccurredAt:a.proposedOccurredAt,reviewedAt:a.reviewedAt})).sort((a,b)=>a.id.localeCompare(b.id)),
      effective:effective.get(r.id)??[],
    })),
    leaves:leaves.filter(l=>l.startAt<period.endsAt&&l.endAt>new Date(+period.startsAt-86400000)).sort((a,b)=>+a.startAt-+b.startAt||+a.endAt-+b.endAt),
  };
  const calendarPreview = buildWorktimeCalendar([...byDate.keys()], [...effective.values()], asOf);
  return { ...basePreview, deficitPreview, scheduledOvertimePreview, scheduledPremiumPreview, scheduledOvertimeReconciliation, unscheduledPremiumPreview, specialOvertimeEvidencePreview, specialOvertimeDecisionPreview, reconciliationReview, unifiedWorkPreview, finalCandidate, calendarPreview, reviewRecordStates, reviewExactEvidence, scheduledDecisionHistory: decisions };
}
