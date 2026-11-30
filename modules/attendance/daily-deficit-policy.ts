import { calculateExactDailyCoverage, normalizeWorkIntervals, roundDailyCoverage, type DailyWorkInput } from "./monthly-work-policy";

const MINUTE = 60_000;

/** Exact scheduled coverage, in milliseconds. The daily diagnostic rejects
 * overlapping duty evidence; the legacy monthly reducer keeps its union rule.
 * Touching segments form one shift; a wholly missed segment is absence.
 * Raw coverage is independent of subsequent compensation and approval. */
export function calculateDailyDeficit(input: DailyWorkInput) {
  const result = calculateExactDailyCoverage(input,true,true);
  const legacyUncoveredMinutes = roundDailyCoverage(result).uncoveredMinutes;
  const roundingOnlyMinutes = legacyUncoveredMinutes - Math.ceil(result.uncovered / MINUTE);
  if (roundingOnlyMinutes < 0 || roundingOnlyMinutes > 1) throw new Error("Inconsistent legacy rounding");
  return { milliseconds: result, legacyUncoveredMinutes, roundingOnlyMinutes };
}

/** Eligible presence is a server-selected subset of effective paid presence.
 * The caller must exclude special days, other periods and uncertain evidence.
 * No transfer between work-date rows and no approval of overtime here. */
export function calculateDeficitCompensation(input: DailyWorkInput, eligiblePresence: DailyWorkInput["attendance"]) {
  const raw = calculateExactDailyCoverage(input, true, true);
  const actual = normalizeWorkIntervals(input.attendance, true);
  const eligible = normalizeWorkIntervals(eligiblePresence, true);
  if (eligible.some(([start, end]) => !actual.some(([a, b]) => a <= start && end <= b))) {
    throw new Error("Compensation must use actual paid presence");
  }
  const leave = normalizeWorkIntervals(input.approvedLeave, true);
  if (raw.leavePresenceOverlap > 0 || eligible.some(([a, b]) => leave.some(([s, e]) => a < e && b > s))) throw new Error("Conflicting approved leave");
  const eligibleOutside = raw.required === 0 ? 0 : calculateExactDailyCoverage({
    required: input.required, attendance: eligiblePresence, approvedLeave: [],
  }, true, true).outsideShiftPresence;
  const compensated = Math.min(raw.uncovered, eligibleOutside);
  return {
    eligibleOutside,
    compensated,
    remainingDeficit: raw.uncovered - compensated,
    remainingCandidateOvertime: eligibleOutside - compensated,
    excludedOutside: raw.outsideShiftPresence - eligibleOutside,
  };
}

export type DeficitPreviewDay = DailyWorkInput & {
  workDate: string;
  unresolvedReasons?: string[];
  compensationAttendance?: DailyWorkInput["attendance"];
};

/** A completed timeline is still a preview, not an approved payroll result.
 * Do not present a partial/future day or an unresolved record as an absence.
 * An overnight duty remains open until its actual end, not local midnight. */
export function previewDailyDeficits(days: readonly DeficitPreviewDay[], asOf: Date) {
  const now = asOf.getTime();
  if (!Number.isFinite(now)) throw new Error("Invalid preview time");
  const rows = days.map(day => {
    const base = { workDate: day.workDate, reasons: [...(day.unresolvedReasons ?? [])] };
    if (base.reasons.length) return { ...base, status: "REVIEW_REQUIRED" as const, detail: null };
    const duty = normalizeWorkIntervals(day.required, false, true);
    if (duty.some(([, end]) => end > now) || normalizeWorkIntervals(day.attendance, true).some(([, end]) => end > now)) return { ...base, status: "NOT_ELAPSED" as const, detail: null };
    const detail = calculateDailyDeficit(day);
    if (detail.milliseconds.leavePresenceOverlap > 0) return { ...base,
      reasons: [...base.reasons, "هم‌پوشانی حضور و مرخصی تأییدشده نیازمند تطبیق است"],
      status: "REVIEW_REQUIRED" as const, detail: null };
    return { ...base, status: duty.length ? "CALCULATED" as const : "NO_OBLIGATION" as const, detail: { ...detail, compensation: calculateDeficitCompensation(day, day.compensationAttendance ?? []) } };
  });
  return { schemaVersion: 2 as const, asOf: asOf.toISOString(), previewOnly: true as const, rows };
}
