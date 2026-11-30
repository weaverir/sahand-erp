import { createHash } from "node:crypto";
import { calculateDeficitCompensation, type previewDailyDeficits, type DeficitPreviewDay } from "./daily-deficit-policy";
import { normalizeWorkIntervals } from "./monthly-work-policy";
import type { MonthlyPeriodState } from "./monthly-work-save-policy";

const MINUTE = 60_000;
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
type Scope = { periodId: string; employeeUserId: string; workDate: string };
type Source = { source: string; sourceId: string | null; version: number | null };
type RecordIdentity = { id: string; employeeAssignmentId: string; status: string };
type PreviewRow = ReturnType<typeof previewDailyDeficits>["rows"][number];
export type ScheduledOvertimeEvidence = {
  schemaVersion: 1;
  scope: Scope;
  evidenceKey: string;
  compensatedMilliseconds: number;
  candidateMilliseconds: number;
  excludedMilliseconds: number;
  maxApprovalMinutes: number;
};
export type ScheduledOvertimeRow = { workDate: string } & (
  { status: "REVIEW_REQUIRED" | "NOT_ELAPSED" | "NO_CANDIDATE" | "OUT_OF_SCOPE"; evidence: null } |
  { status: "PENDING" | "ZERO_CAPACITY"; evidence: ScheduledOvertimeEvidence });

function validScope(scope: Scope): boolean {
  if (!idPattern.test(scope.periodId) || !idPattern.test(scope.employeeUserId) || !/^\d{4}-\d{2}-\d{2}$/.test(scope.workDate)) return false;
  const date = new Date(`${scope.workDate}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === scope.workDate;
}

/** Only the server's trusted monthly diagnostic may supply day, row and source.
 * This is ordinary scheduled overtime, AFTER compensation, not the separate
 * zero-duty classification or premium-day overtime. No approval is inferred.
 * The fingerprint binds effective coverage, eligibility, origin and identity;
 * it is a comparison token, never an authorization or a signed credential. */
export function buildScheduledOvertimeRow(input: {
  scope: Scope; day: DeficitPreviewDay; row: PreviewRow;
  source: Source; records: readonly RecordIdentity[];
  periodStartsAt: Date; periodEndsAt: Date; hasDecisionHistory?: boolean;
}): ScheduledOvertimeRow {
  const { scope, day, row, source, records } = input;
  const base = { workDate: scope.workDate };
  if (!validScope(scope) || scope.workDate !== day.workDate || scope.workDate !== row.workDate) throw new Error("Invalid overtime scope");
  if (row.status === "REVIEW_REQUIRED" || row.status === "NOT_ELAPSED") return { ...base, status: row.status, evidence: null };
  if (!row.detail) throw new Error("Missing calculated evidence");
  if (row.status === "NO_OBLIGATION" || !["WEEKLY", "EMPLOYEE", "UNIT", "COMPANY"].includes(source.source)) return { ...base, status: "OUT_OF_SCOPE", evidence: null };
  const c = calculateDeficitCompensation(day, day.compensationAttendance ?? []);
  if (Object.entries(c).some(([key, value]) => row.detail?.compensation[key as keyof typeof c] !== value)) throw new Error("Inconsistent compensation evidence");
  if (c.remainingCandidateOvertime === 0 && !input.hasDecisionHistory) return { ...base, status: c.excludedOutside > 0 ? "OUT_OF_SCOPE" : "NO_CANDIDATE", evidence: null };
  const starts = input.periodStartsAt.getTime(), ends = input.periodEndsAt.getTime();
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || starts >= ends ||
      !source.sourceId || !idPattern.test(source.sourceId) ||
      (source.source === "WEEKLY" ? !Number.isSafeInteger(source.version) || source.version! < 1 : source.version !== null)) throw new Error("Invalid overtime basis");
  const sortedRecords = [...records].sort((a,b) => a.id.localeCompare(b.id));
  if (!sortedRecords.length || new Set(sortedRecords.map(r => r.id)).size !== sortedRecords.length || sortedRecords.some(r =>
    !idPattern.test(r.id) || !idPattern.test(r.employeeAssignmentId) || !["COMPLETED", "APPROVED"].includes(r.status))) {
    return { ...base, status: "REVIEW_REQUIRED", evidence: null };
  }
  const eligible = normalizeWorkIntervals(day.compensationAttendance ?? [], true);
  if (eligible.some(([a,b]) => a < starts || b > ends)) throw new Error("Overtime eligibility outside period");
  const canonical = [1, scope.periodId, scope.employeeUserId, scope.workDate, starts, ends,
    source.source, source.sourceId, source.version, sortedRecords.map(r => [r.id, r.employeeAssignmentId, r.status]),
    normalizeWorkIntervals(day.required, false, true), normalizeWorkIntervals(day.attendance, true),
    normalizeWorkIntervals(day.approvedLeave, true), eligible];
  const evidenceKey = createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  return { ...base, status: c.remainingCandidateOvertime === 0 ? "ZERO_CAPACITY" : "PENDING", evidence: { schemaVersion: 1, scope: { ...scope }, evidenceKey,
    compensatedMilliseconds: c.compensated, candidateMilliseconds: c.remainingCandidateOvertime,
    excludedMilliseconds: c.excludedOutside, maxApprovalMinutes: Math.floor(c.remainingCandidateOvertime / MINUTE) } };
}

export type ScheduledOvertimeDecision = {
  schemaVersion: 1; scope: Scope; evidenceKey: string;
  status: "APPROVED" | "PARTIALLY_APPROVED" | "REJECTED";
  approvedMinutes: number; rejectedMilliseconds: number;
  reviewerUserId: string; decidedAt: string; reason: string;
};

/** Pure decision validator for the future write service. Caller must authorize
 * the real reviewer, lock the period, reload fresh evidence, enforce unique
 * final decision and audit atomically. It cannot approve/persist anything itself.
 * Whole-minute approval is conservative; any fractional remainder stays explicit. */
export function decideScheduledOvertime(input: {
  current: ScheduledOvertimeRow; expectedEvidenceKey: string;
  periodStatus: MonthlyPeriodState; reviewerUserId: string;
  action: "APPROVE" | "REJECT"; approvedMinutes: number;
  reason: string; decidedAt: Date; previousDecision?: ScheduledOvertimeDecision | null; retirePreviousDecisionId?: string;
}): ScheduledOvertimeDecision {
  if (!["OPEN", "REOPENED", "PENDING_REVIEW"].includes(input.periodStatus)) throw new Error("Overtime decision blocked by period state");
  if (input.previousDecision) throw new Error("Overtime already decided; reconciliation required");
  const current = input.current;
  if ((current.status !== "PENDING" && current.status !== "ZERO_CAPACITY") || !current.evidence) throw new Error("Overtime evidence is not ready");
  const e = current.evidence;
  if (!validScope(e.scope) || current.workDate !== e.scope.workDate || e.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(e.evidenceKey) ||
      e.evidenceKey !== input.expectedEvidenceKey || !Number.isSafeInteger(e.candidateMilliseconds) || e.candidateMilliseconds < 0 ||
      (current.status === "ZERO_CAPACITY" ? e.candidateMilliseconds !== 0 || !idPattern.test(input.retirePreviousDecisionId ?? "") || input.action !== "REJECT" : e.candidateMilliseconds === 0) ||
      e.maxApprovalMinutes !== Math.floor(e.candidateMilliseconds / MINUTE) ||
      ![e.compensatedMilliseconds,e.excludedMilliseconds].every(n => Number.isSafeInteger(n) && n >= 0)) throw new Error("Stale or invalid overtime evidence");
  if (!idPattern.test(input.reviewerUserId) || input.reviewerUserId === e.scope.employeeUserId) throw new Error("Invalid overtime reviewer");
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 2000 || !Number.isFinite(input.decidedAt.getTime())) throw new Error("Invalid decision reason or time");
  const minutes = input.approvedMinutes;
  if (!Number.isSafeInteger(minutes) || minutes < 0 || minutes > e.maxApprovalMinutes ||
      (input.action === "APPROVE" ? minutes === 0 : input.action !== "REJECT" || minutes !== 0)) throw new Error("Invalid approved overtime minutes");
  const rejectedMilliseconds = e.candidateMilliseconds - minutes * MINUTE;
  return { schemaVersion: 1, scope: { ...e.scope }, evidenceKey: e.evidenceKey,
    status: minutes === 0 ? "REJECTED" : rejectedMilliseconds === 0 ? "APPROVED" : "PARTIALLY_APPROVED",
    approvedMinutes: minutes, rejectedMilliseconds, reviewerUserId: input.reviewerUserId,
    decidedAt: input.decidedAt.toISOString(), reason };
}
