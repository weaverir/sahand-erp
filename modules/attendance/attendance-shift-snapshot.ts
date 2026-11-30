import type { RequiredShift, WeeklySchedule } from "./required-shift-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

type VersionedException = { id: string; version: number };
type SnapshotBasis = {
  employeeAssignmentId: string;
  workDate: Date;
  requiredMinutes: number;
  shiftAssignmentId: string | null;
  exceptionalShiftId: string | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
};

/** Immutable evidence, not a new payroll calculation. A missing schedule is
 * distinguishable from an explicitly published empty or holiday schedule. */
export function makeAttendanceShiftSnapshot(
  basis: SnapshotBasis,
  plan: RequiredShift,
  schedules: readonly Pick<WeeklySchedule, "id" | "version">[],
  exceptions: readonly VersionedException[],
) {
  const bounds = getTehranWorkDateBounds(basis.workDate);
  if (plan.issue || plan.source === "INVALID" || !basis.employeeAssignmentId ||
      plan.requiredMinutes !== basis.requiredMinutes || !Number.isInteger(plan.requiredMinutes) ||
      plan.requiredMinutes < 0 || plan.requiredMinutes > 1440) throw new Error("Invalid shift snapshot basis");
  const recurring = plan.source === "EMPLOYEE" || plan.source === "UNIT" || plan.source === "COMPANY";
  const hasSource = recurring || plan.source === "WEEKLY" || plan.source === "EXCEPTIONAL";
  if ((hasSource ? !plan.sourceId : plan.sourceId !== null) ||
      basis.shiftAssignmentId !== (recurring ? plan.sourceId : null) ||
      basis.exceptionalShiftId !== (plan.source === "EXCEPTIONAL" ? plan.sourceId : null)) throw new Error("Invalid shift snapshot source");
  let sourceVersion: number | null = null;
  if (plan.source === "WEEKLY" || plan.source === "EXCEPTIONAL") {
    const matches = (plan.source === "WEEKLY" ? schedules : exceptions).filter(row => row.id === plan.sourceId);
    if (matches.length !== 1 || !Number.isSafeInteger(matches[0].version) || matches[0].version < 1) throw new Error("Invalid shift snapshot source version");
    sourceVersion = matches[0].version;
    if (plan.source === "EXCEPTIONAL" && sourceVersion !== 2) throw new Error("Invalid approved exception version");
  }
  let total = 0;
  let previousEnd = -Infinity;
  const intervals = plan.intervals.map(({ startAt, endAt }) => {
    const start = Date.parse(startAt), end = Date.parse(endAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start % 60000 || end % 60000 ||
        startAt !== new Date(start).toISOString() || endAt !== new Date(end).toISOString() ||
        start < +bounds.startsAt || start >= +bounds.endsAt || end <= start ||
        end - start >= 86400000 || start < previousEnd) throw new Error("Invalid shift snapshot interval");
    total += (end - start) / 60000;
    previousEnd = end;
    return { startAt, endAt };
  });
  if (total !== plan.requiredMinutes || (!hasSource && total !== 0) ||
      (basis.scheduledStartAt?.toISOString() ?? null) !== (intervals[0]?.startAt ?? null) ||
      (basis.scheduledEndAt?.toISOString() ?? null) !== (intervals.at(-1)?.endAt ?? null)) throw new Error("Invalid shift snapshot totals");
  return {
    schemaVersion: 1,
    employeeAssignmentId: basis.employeeAssignmentId,
    workDate: basis.workDate.toISOString().slice(0, 10),
    source: plan.source,
    sourceId: plan.sourceId,
    sourceVersion,
    requiredMinutes: plan.requiredMinutes,
    intervals,
  };
}

type ShiftSnapshot = ReturnType<typeof makeAttendanceShiftSnapshot>;
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Compare by named fields, not JSON key order (PostgreSQL JSONB reorders keys).
 * Unknown schemas and malformed data fail closed, never fall back to legacy. */
export function matchesAttendanceShiftSnapshot(value: unknown, expected: ShiftSnapshot): boolean {
  if (!object(value) || Object.keys(value).length !== 8 ||
      value.schemaVersion !== expected.schemaVersion || value.employeeAssignmentId !== expected.employeeAssignmentId ||
      value.workDate !== expected.workDate || value.source !== expected.source || value.sourceId !== expected.sourceId ||
      value.sourceVersion !== expected.sourceVersion || value.requiredMinutes !== expected.requiredMinutes ||
      !Array.isArray(value.intervals) || value.intervals.length !== expected.intervals.length) return false;
  return expected.intervals.every((interval, i) => {
    const actual: unknown = (value.intervals as unknown[])[i];
    return object(actual) && Object.keys(actual).length === 2 && actual.startAt === interval.startAt && actual.endAt === interval.endAt;
  });
}

/** Historical rows without evidence are NOT backfilled from today's plan. */
export function attendanceShiftSnapshotConsistent(
  value: unknown,
  basis: SnapshotBasis,
  plan: RequiredShift | undefined,
  schedules: readonly Pick<WeeklySchedule, "id" | "version">[],
  exceptions: readonly VersionedException[],
): boolean {
  if (value === null || value === undefined) return true;
  if (!plan) return false;
  try {
    return matchesAttendanceShiftSnapshot(value, makeAttendanceShiftSnapshot(basis, plan, schedules, exceptions));
  } catch { return false; }
}
