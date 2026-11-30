import type { previewDailyDeficits } from "./daily-deficit-policy";
import type { ScheduledOvertimeRow } from "./scheduled-overtime-policy";
import type { ScheduledPremiumRow } from "./scheduled-premium-policy";

const MINUTE = 60_000;
type DeficitRow = ReturnType<typeof previewDailyDeficits>["rows"][number];
export type StoredOvertimeDecision = {
  id?: string; previousDecisionId?: string | null;
  periodId: string; employeeUserId: string; workDate: Date; schemaVersion: number;
  evidenceKey: string; candidateMilliseconds: number; compensatedMilliseconds: number; excludedMilliseconds: number;
  approvedMinutes: number; rejectedMilliseconds: number; status: string;
  reviewerUserId: string; reason: string; decidedAt: Date; periodRevision: number;
};
type Detail = {
  rawOutsideDuty: number; compensated: number; pendingOrdinaryOvertime: number;
  approvedOrdinaryOvertime: number; rejectedOrdinaryOvertime: number; excludedOutsideDuty: number;
};
type ReconciliationRow = { workDate: string; status: "RECORDED" | "UNDECIDED" | "NO_CANDIDATE" | "OUT_OF_SCOPE" | "OUTSIDE_ORIGIN_PERIOD" | "STALE" | "REVIEW_REQUIRED" | "NOT_ELAPSED"; detail: Detail | null };
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const dateKey = (d: Date) => d.toISOString().slice(0,10);

/** Reconcile at work-date origin, not at individual civil slices. The stored
 * decision is a quantity, NOT an interval selection. Never infer which night
 * minutes were approved or consumed by compensation. No payroll transfer. */
export function reconcileScheduledPremium(input: {
  periodId: string; employeeUserId: string; periodDates: ReadonlySet<string>;
  deficits: readonly DeficitRow[]; candidates: readonly ScheduledOvertimeRow[];
  premiumRows: readonly ScheduledPremiumRow[]; decisions: readonly StoredOvertimeDecision[];
}) {
  const byDate = new Map<string, ScheduledPremiumRow[]>();
  const ids = new Set<string>();
  for (const row of input.premiumRows) {
    if (ids.has(row.recordId)) throw new Error("Duplicate premium record");
    ids.add(row.recordId);
    const group = byDate.get(row.workDate) ?? [];
    group.push(row); byDate.set(row.workDate,group);
  }
  const decisions = new Map<string, StoredOvertimeDecision>();
  const history = new Map<string, StoredOvertimeDecision[]>();
  for (const decision of input.decisions) {
    const date = dateKey(decision.workDate);
    if (!input.periodDates.has(date) || decision.employeeUserId !== input.employeeUserId) throw new Error("Invalid decision scope");
    const group = history.get(date) ?? [];
    group.push(decision); history.set(date, group);
  }
  for (const [date, group] of history) {
    group.sort((a,b)=>a.periodRevision-b.periodRevision);
    const seen = new Set<string>();
    for (const [i,d] of group.entries()) {
      const prev = group[i-1];
      if (d.id && seen.has(d.id)) throw Error("Duplicate decision identity");
      if (d.id) seen.add(d.id);
      if ((!prev && d.previousDecisionId) || (prev && (!prev.id || !d.id || d.previousDecisionId !== prev.id || d.periodId !== prev.periodId || d.periodRevision <= prev.periodRevision || d.evidenceKey === prev.evidenceKey))) throw Error("Invalid decision history");
    }
    decisions.set(date,group[group.length-1]);
    if (!byDate.has(date)) byDate.set(date,[]);
  }
  const deficits = new Map(input.deficits.map(r=>[r.workDate,r]));
  const candidates = new Map(input.candidates.map(r=>[r.workDate,r]));
  if (deficits.size !== input.deficits.length || candidates.size !== input.candidates.length) throw new Error("Duplicate origin evidence");
  for (const candidate of input.candidates) {
    if ((candidate.status === "PENDING" || candidate.status === "ZERO_CAPACITY") && !byDate.has(candidate.workDate)) byDate.set(candidate.workDate,[]);
  }
  const rows: ReconciliationRow[] = [];
  for (const [workDate,group] of [...byDate].sort(([a],[b])=>a.localeCompare(b))) {
    const saved = decisions.get(workDate);
    const unresolved = (status: "REVIEW_REQUIRED" | "NOT_ELAPSED" = "REVIEW_REQUIRED") => rows.push({workDate,status:saved ? "STALE" : status,detail:null});
    if (!group.length || group.some(r=>r.status==="REVIEW_REQUIRED")) { unresolved(); continue; }
    if (group.some(r=>r.status==="NOT_ELAPSED")) { unresolved("NOT_ELAPSED"); continue; }
    let raw = 0, regular = 0, paid = 0, inDuty = 0;
    let valid = true;
    for (const row of group) {
      if (!row.slices) { valid=false; break; }
      for (const s of row.slices) {
        if (!input.periodDates.has(s.civilDate) || ![s.paidPresence,s.inDutyPresence,s.outsideDutyPresence,s.netWork,s.nightNetWork,s.nightInDutyNetWork,s.nightOutsideDutyNetWork].every(safe) ||
          s.paidPresence !== s.inDutyPresence+s.outsideDutyPresence || s.netWork>s.paidPresence || s.nightNetWork>s.netWork ||
          s.nightNetWork!==s.nightInDutyNetWork+s.nightOutsideDutyNetWork || s.nightInDutyNetWork>s.inDutyPresence || s.nightOutsideDutyNetWork>s.outsideDutyPresence ||
          !["REGULAR","OFFICIAL_HOLIDAY","FRIDAY","REST_DAY"].includes(s.dayKind)) {valid=false; break;}
        raw+=s.outsideDutyPresence; paid+=s.paidPresence; inDuty+=s.inDutyPresence;
        if (s.dayKind==="REGULAR") regular+=s.outsideDutyPresence;
      }
    }
    if (!valid || ![raw,regular,paid,inDuty].every(safe)) { unresolved(); continue; }
    const detail: Detail = {rawOutsideDuty:raw,compensated:0,pendingOrdinaryOvertime:0,approvedOrdinaryOvertime:0,rejectedOrdinaryOvertime:0,excludedOutsideDuty:raw};
    if (!input.periodDates.has(workDate)) {
      // Previous-origin carry is visible as actual presence but its decision
      // belongs to another origin period. Do not consume it here.
      rows.push({workDate,status:"OUTSIDE_ORIGIN_PERIOD",detail}); continue;
    }
    const d = deficits.get(workDate), candidate = candidates.get(workDate);
    if (!d || !candidate || !d.detail || d.status!=="CALCULATED" || candidate.status==="REVIEW_REQUIRED" || candidate.status==="NOT_ELAPSED") {unresolved(d?.status==="NOT_ELAPSED" ? "NOT_ELAPSED" : "REVIEW_REQUIRED"); continue;}
    const c = d.detail.compensation, m = d.detail.milliseconds;
    if (![c.eligibleOutside,c.compensated,c.remainingCandidateOvertime,c.excludedOutside,c.remainingDeficit,m.outsideShiftPresence,m.presence,m.inShiftPresence,m.uncovered].every(safe) ||
        paid>m.presence || inDuty>m.inShiftPresence || raw>m.outsideShiftPresence || c.eligibleOutside>regular || c.eligibleOutside>raw ||
        c.compensated!==Math.min(m.uncovered,c.eligibleOutside) || c.compensated+c.remainingDeficit!==m.uncovered ||
        c.compensated+c.remainingCandidateOvertime!==c.eligibleOutside || c.excludedOutside+c.eligibleOutside!==m.outsideShiftPresence) {unresolved();continue;}
    detail.compensated=c.compensated;
    detail.excludedOutsideDuty=raw-c.eligibleOutside;
    if (candidate.status!=="PENDING" && candidate.status!=="ZERO_CAPACITY") {
      if (saved || c.remainingCandidateOvertime!==0) {unresolved();continue;}
      rows.push({workDate,status:candidate.status==="OUT_OF_SCOPE"?"OUT_OF_SCOPE":"NO_CANDIDATE",detail}); continue;
    }
    const e = candidate.evidence;
    if (e.schemaVersion!==1 || e.scope.periodId!==input.periodId || e.scope.employeeUserId!==input.employeeUserId || e.scope.workDate!==workDate ||
        !/^[a-f0-9]{64}$/.test(e.evidenceKey) || e.candidateMilliseconds!==c.remainingCandidateOvertime || (candidate.status==="ZERO_CAPACITY" ? e.candidateMilliseconds!==0 : e.candidateMilliseconds<=0) ||
        e.compensatedMilliseconds!==c.compensated || e.excludedMilliseconds!==c.excludedOutside || e.maxApprovalMinutes!==Math.floor(e.candidateMilliseconds/MINUTE)) {unresolved();continue;}
    if (!saved) {
      if (candidate.status === "ZERO_CAPACITY") { unresolved(); continue; }
      detail.pendingOrdinaryOvertime=e.candidateMilliseconds;
      rows.push({workDate,status:"UNDECIDED",detail}); continue;
    }
    const approved = saved.approvedMinutes*MINUTE;
    const expectedStatus = approved===0 ? "REJECTED" : approved===e.candidateMilliseconds ? "APPROVED" : "PARTIALLY_APPROVED";
    if ((candidate.status === "ZERO_CAPACITY" && !saved.previousDecisionId) || saved.periodId!==input.periodId || saved.schemaVersion!==1 || saved.evidenceKey!==e.evidenceKey || saved.candidateMilliseconds!==e.candidateMilliseconds ||
        saved.compensatedMilliseconds!==e.compensatedMilliseconds || saved.excludedMilliseconds!==e.excludedMilliseconds ||
        !safe(saved.approvedMinutes) || saved.approvedMinutes>e.maxApprovalMinutes || !safe(saved.rejectedMilliseconds) ||
        approved+saved.rejectedMilliseconds!==e.candidateMilliseconds || saved.status!==expectedStatus ||
        !saved.reviewerUserId || saved.reviewerUserId===input.employeeUserId || !safe(saved.periodRevision) || saved.periodRevision<1 ||
        !Number.isFinite(+saved.decidedAt) || typeof saved.reason!=="string" || saved.reason.trim().length<5 || saved.reason.length>2000) {unresolved();continue;}
    detail.approvedOrdinaryOvertime=approved; detail.rejectedOrdinaryOvertime=saved.rejectedMilliseconds;
    rows.push({workDate,status:"RECORDED",detail});
  }
  return {schemaVersion:1 as const,previewOnly:true as const,rows};
}
