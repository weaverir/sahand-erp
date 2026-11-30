import { calculateAttendance, type AttendancePunch } from "./attendance-calculator";
import { allocateWork, allocationPresence, type AllocationDay, type AllocatedDay, type AllocationDayKind } from "./work-allocation-policy";

export const allocationKinds = ["REGULAR", "OFFICIAL_HOLIDAY", "FRIDAY", "REST_DAY"] as const;
export type ClassifiedAllocation = {
  schemaVersion: 1;
  byKind: Record<AllocationDayKind, { regularMinutes: number; overtimeMinutes: number }>;
  presenceMinutes: number;
  rejectedMinutes: number;
  pendingMinutes: number;
};
export type AllocationRecord = {
  id: string;
  workDate: string;
  status: string;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  workAllocation: unknown;
  punches: AttendancePunch[];
  hasPendingCorrection: boolean;
  /** False when a new approved shift conflicts with the original zero-minute snapshot. */
  scheduleConsistent: boolean;
};
export type AllocationIssue = { workDate: string; reason: string };
const validObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const safeMinutes = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Never accept an approval solely because a JSON object exists. Reconstruct
 * the authoritative day capacities and verify each stored bucket and reviewer. */
export function verifyStoredAllocation(record: AllocationRecord, expected: AllocationDay[]): AllocatedDay[] {
  const a = record.workAllocation;
  if (record.status !== "APPROVED" || !record.approvedAt || !record.approvedByUserId || !validObject(a) ||
      a.schemaVersion !== 1 || a.approvedByUserId !== record.approvedByUserId || a.approvedAt !== record.approvedAt.toISOString() ||
      typeof a.reason !== "string" || a.reason.trim().length < 5 || a.reason.length > 2000 ||
      typeof a.evidenceKey !== "string" || !/^[a-f0-9]{64}$/.test(a.evidenceKey) || !Array.isArray(a.days)) {
    throw new Error("تعیین تکلیف معتبر و تأییدشده وجود ندارد");
  }
  const choices = a.days.map((d: unknown) => {
    if (!validObject(d)) throw new Error("جزئیات تعیین تکلیف نامعتبر است");
    return { date: d.date, regularMinutes: d.regularMinutes, overtimeMinutes: d.overtimeMinutes };
  });
  const verified = allocateWork(expected, choices);
  for (const day of verified) {
    const saved = a.days.find((d: unknown) => validObject(d) && d.date === day.date);
    if (!validObject(saved) || Object.keys(saved).sort().join(",") !== "availableMinutes,date,dayKind,overtimeMinutes,regularMinutes,rejectedMinutes" ||
        saved.dayKind !== day.dayKind || saved.availableMinutes !== day.availableMinutes || saved.rejectedMinutes !== day.rejectedMinutes) {
      throw new Error("نوع روز یا ظرفیت حضور پس از تعیین تکلیف تغییر کرده است");
    }
  }
  return verified;
}

export function emptyClassifiedAllocation(): ClassifiedAllocation {
  return { schemaVersion: 1, byKind: { REGULAR: { regularMinutes: 0, overtimeMinutes: 0 }, OFFICIAL_HOLIDAY: { regularMinutes: 0, overtimeMinutes: 0 }, FRIDAY: { regularMinutes: 0, overtimeMinutes: 0 }, REST_DAY: { regularMinutes: 0, overtimeMinutes: 0 } }, presenceMinutes: 0, rejectedMinutes: 0, pendingMinutes: 0 };
}

type Interval = { startAt: string; endAt: string };
export function overlappingAllocationIds(records: { id: string; intervals: Interval[] }[]): Set<string> {
  const result = new Set<string>();
  const ranges = records.flatMap(r => r.intervals.map(i => ({ id: r.id, start: Date.parse(i.startAt), end: Date.parse(i.endAt) }))).sort((a,b) => a.start-b.start);
  let active: typeof ranges = [];
  for (const range of ranges) {
    active = active.filter(r => r.end > range.start);
    for (const previous of active) if (previous.id !== range.id) { result.add(previous.id); result.add(range.id); }
    active.push(range);
  }
  return result;
}

/** A classified minute belongs to exactly one civil day and one bucket.
 * Legacy scheduled totals intentionally do not consume these records. */
export function summarizeClassifiedAllocations(input: {
  records: AllocationRecord[];
  periodDates: ReadonlySet<string>;
  classify: (record: AllocationRecord, date: string) => AllocationDayKind;
  overlappingIds: ReadonlySet<string>;
}): { allocation: ClassifiedAllocation; issues: AllocationIssue[] } {
  const allocation = emptyClassifiedAllocation();
  const issues: AllocationIssue[] = [];
  const seen = new Set<string>();
  for (const record of input.records) {
    if (seen.has(record.id)) throw new Error("Duplicate allocation record");
    seen.add(record.id);
    let actual: ReturnType<typeof allocationPresence>;
    const related = new Set<string>([record.workDate]);
    // Invalid/open evidence may still touch the month; never silently omit it.
    for (const punch of record.punches) {
      const ms = new Date(punch.occurredAt).getTime();
      if (Number.isFinite(ms)) related.add(new Date(ms + 210 * 60000).toISOString().slice(0,10));
    }
    try {
      actual = allocationPresence(record.punches);
    } catch {
      const date = [...related].sort().find(d => input.periodDates.has(d));
      if (date) issues.push({ workDate: date, reason: "تردد بدون شیفت ناقص یا نامعتبر است" });
      continue;
    }
    const inside = actual.filter(d => input.periodDates.has(d.date));
    if (!inside.length) continue;
    // Overlap makes the number of unique minutes uncertain. No amount is approved
    // or added to pending totals until the conflicting records are corrected.
    if (input.overlappingIds.has(record.id)) {
      issues.push({ workDate: inside[0].date, reason: "تداخل حضور بین چند رکورد کارمند" });
      continue;
    }
    const presence = inside.reduce((sum, d) => sum + d.availableMinutes, 0);
    allocation.presenceMinutes += presence;
    try {
      if (record.hasPendingCorrection || !record.scheduleConsistent) throw new Error("اصلاح باز یا تغییر برنامه شیفت نیازمند بررسی است");
      const expected = actual.map(d => ({ ...d, dayKind: input.classify(record,d.date) }));
      const verified = verifyStoredAllocation(record, expected);
      for (const day of verified.filter(d => input.periodDates.has(d.date))) {
        const bucket = allocation.byKind[day.dayKind];
        bucket.regularMinutes += day.regularMinutes;
        bucket.overtimeMinutes += day.overtimeMinutes;
        allocation.rejectedMinutes += day.rejectedMinutes;
      }
    } catch (error) {
      allocation.pendingMinutes += presence;
      issues.push({ workDate: inside[0].date, reason: error instanceof Error ? error.message : "تعیین تکلیف نامعتبر است" });
    }
  }
  assertClassifiedAllocation(allocation);
  return { allocation, issues };
}

/** Strict persistence/response shape. Null on old rows means not calculated. */
export function assertClassifiedAllocation(value: unknown): asserts value is ClassifiedAllocation {
  if (!validObject(value) || value.schemaVersion !== 1 || !validObject(value.byKind) || Object.keys(value.byKind).sort().join(",") !== [...allocationKinds].sort().join(",") ||
      !safeMinutes(value.presenceMinutes) || !safeMinutes(value.rejectedMinutes) || !safeMinutes(value.pendingMinutes)) throw new Error("Invalid classified monthly totals");
  let accounted = value.rejectedMinutes + value.pendingMinutes;
  for (const kind of allocationKinds) {
    const bucket = value.byKind[kind];
    if (!validObject(bucket) || !safeMinutes(bucket.regularMinutes) || !safeMinutes(bucket.overtimeMinutes)) throw new Error("Invalid classified monthly bucket");
    accounted += bucket.regularMinutes + bucket.overtimeMinutes;
  }
  if (!Number.isSafeInteger(accounted) || accounted !== value.presenceMinutes) throw new Error("Classified monthly minutes do not reconcile");
}

export function closedPresenceIntervals(punches: AttendancePunch[]): Interval[] {
  return calculateAttendance({ punches, requiredMinutes: 0 }).presenceIntervals;
}
