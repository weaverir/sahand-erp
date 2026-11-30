// Client-safe projection: never import the server crypto policy at runtime.
export type OvertimeViewScope = { periodId: string; employeeUserId: string; workDate: string };
const states = ["OPEN", "REOPENED", "PENDING_REVIEW", "CALCULATING", "CLOSED"];
const statuses = ["PENDING", "ZERO_CAPACITY", "NO_CANDIDATE", "OUT_OF_SCOPE", "NOT_ELAPSED", "REVIEW_REQUIRED"];
const invalid = () => new Error("پاسخ اضافه‌کاری معتبر نیست؛ دوباره دریافت کنید.");
function obj(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw invalid();
  return x as Record<string, unknown>;
}
function nat(x: unknown): number {
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < 0) throw invalid();
  return x;
}
function str(x: unknown): string { if (typeof x !== "string") throw invalid(); return x; }
function sameScope(x: unknown, expected: OvertimeViewScope) {
  const v = obj(x);
  if (v.periodId !== expected.periodId || v.employeeUserId !== expected.employeeUserId || v.workDate !== expected.workDate) throw invalid();
}
function key(x: unknown) { const k = str(x); if (!/^[a-f0-9]{64}$/.test(k)) throw invalid(); return k; }
export function parseOvertimeView(raw: unknown, scope: OvertimeViewScope) {
  const v = obj(raw), row = obj(v.row);
  sameScope(v.scope, scope);
  const periodStatus = str(v.periodStatus), revision = nat(v.revision), status = str(row.status), decisionState = str(v.decisionState);
  if (v.previewOnly !== true || !states.includes(periodStatus) || revision < 1 || revision >= 2147483647 || row.workDate !== scope.workDate || !statuses.includes(status) || !["UNDECIDED", "RECORDED", "STALE"].includes(decisionState) || typeof v.canDecide !== "boolean") throw invalid();
  let evidence = null;
  if (status === "PENDING" || status === "ZERO_CAPACITY") {
    const e = obj(row.evidence); sameScope(e.scope, scope);
    const candidateMilliseconds = nat(e.candidateMilliseconds), compensatedMilliseconds = nat(e.compensatedMilliseconds), excludedMilliseconds = nat(e.excludedMilliseconds), maxApprovalMinutes = nat(e.maxApprovalMinutes);
    if (e.schemaVersion !== 1 || (status === "ZERO_CAPACITY" ? candidateMilliseconds !== 0 : candidateMilliseconds === 0) || maxApprovalMinutes !== Math.floor(candidateMilliseconds / 60000)) throw invalid();
    evidence = { evidenceKey: key(e.evidenceKey), candidateMilliseconds, compensatedMilliseconds, excludedMilliseconds, maxApprovalMinutes };
  } else if (row.evidence !== null) throw invalid();
  let decision = null;
  if (decisionState === "UNDECIDED") { if (v.decision !== null) throw invalid(); }
  else {
    const d = obj(v.decision);
    if (d.employeeUserId !== scope.employeeUserId || (decisionState === "RECORDED" && d.periodId !== scope.periodId) || typeof d.periodId !== "string" || str(d.workDate) !== `${scope.workDate}T00:00:00.000Z` || d.schemaVersion !== 1) throw invalid();
    const approvedMinutes = nat(d.approvedMinutes), rejectedMilliseconds = nat(d.rejectedMilliseconds), candidateMilliseconds = nat(d.candidateMilliseconds), compensatedMilliseconds = nat(d.compensatedMilliseconds), excludedMilliseconds = nat(d.excludedMilliseconds);
    const decidedAt = str(d.decidedAt), reason = str(d.reason), reviewerUserId = str(d.reviewerUserId), decisionKey = key(d.evidenceKey);
    const decisionStatus = approvedMinutes === 0 ? "REJECTED" : rejectedMilliseconds === 0 ? "APPROVED" : "PARTIALLY_APPROVED";
    if ((candidateMilliseconds === 0 && (typeof d.previousDecisionId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(d.previousDecisionId))) || approvedMinutes * 60000 + rejectedMilliseconds !== candidateMilliseconds || d.status !== decisionStatus || !Number.isFinite(Date.parse(decidedAt)) || reason.trim().length < 5 || reason.length > 2000 || !reviewerUserId || reviewerUserId === scope.employeeUserId) throw invalid();
    const matching = d.periodId === scope.periodId && evidence && evidence.evidenceKey === decisionKey && evidence.candidateMilliseconds === candidateMilliseconds && evidence.compensatedMilliseconds === compensatedMilliseconds && evidence.excludedMilliseconds === excludedMilliseconds;
    if ((decisionState === "RECORDED") !== Boolean(matching)) throw invalid();
    const decisionId = d.id === undefined ? null : str(d.id);
    if (decisionId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(decisionId)) throw invalid();
    decision = { id: decisionId, periodId: str(d.periodId), evidenceKey: decisionKey, status: decisionStatus, approvedMinutes, rejectedMilliseconds, candidateMilliseconds, compensatedMilliseconds, excludedMilliseconds, decidedAt, reason, reviewerUserId };
  }
  if (v.canDecide && ((status === "ZERO_CAPACITY" && decisionState !== "STALE") || (decisionState !== "UNDECIDED" && !(decisionState === "STALE" && decision?.id && decision.periodId === scope.periodId && decision.evidenceKey !== evidence?.evidenceKey)) || !evidence || !["OPEN", "REOPENED", "PENDING_REVIEW"].includes(periodStatus))) throw invalid();
  return { scope, periodStatus, revision, status, decisionState, canDecide: v.canDecide, evidence, decision };
}
export type OvertimeView = ReturnType<typeof parseOvertimeView>;
export function makeOvertimeRequest(view: OvertimeView, action: "APPROVE" | "REJECT", minutes: string, reason: string) {
  const approvedMinutes = action === "REJECT" ? 0 : Number(minutes);
  if (!view.canDecide || !view.evidence || (view.decisionState !== "UNDECIDED" && !(view.decisionState === "STALE" && view.decision?.id)) || (action === "APPROVE" && (!/^\d+$/.test(minutes) || !Number.isSafeInteger(approvedMinutes) || approvedMinutes < 1 || approvedMinutes > view.evidence.maxApprovalMinutes)) || reason.trim().length < 5 || reason.length > 2000) throw new Error("مقدار اضافه‌کاری یا دلیل تصمیم معتبر نیست.");
  return { ...view.scope, revision: view.revision, evidenceKey: view.evidence.evidenceKey, action, approvedMinutes, reason: reason.trim(), ...(view.decisionState === "STALE" && view.decision?.id ? {previousDecisionId:view.decision.id} : {}) };
}
