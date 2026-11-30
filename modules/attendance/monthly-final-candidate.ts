import type { BoundaryReconciliation } from "./monthly-boundary-reconciliation";
import type { buildUnifiedMonthlyPreview } from "./monthly-work-unified-preview";
import type { SpecialDecisionRow } from "./special-overtime-decision-policy";
import { parseSelectedIntervals } from "./special-overtime-decision-policy";
import { validateSpecialOvertimeSelection } from "./special-overtime-evidence";

const kinds = ["REGULAR", "FRIDAY", "OFFICIAL_HOLIDAY", "REST_DAY"] as const;
const natural = (v: number) => Number.isSafeInteger(v) && v >= 0;
const bucket = () => ({ approved: 0, rejected: 0, pending: 0, approvedNet: 0, approvedNightNet: 0 });

/** Exact candidate only: no payroll rates, rounding, or authority to close.
 * Civil presence and origin duty are intentionally separate accounting bases. */
export function buildMonthlyFinalCandidate(summary: ReturnType<typeof buildUnifiedMonthlyPreview>, decisions: readonly SpecialDecisionRow[], boundary?: BoundaryReconciliation, boundaryFirstDate?:string) {
  if (!Number.isFinite(Date.parse(summary.asOf))) throw Error("Invalid calculation time");
  const special = { FRIDAY: bucket(), OFFICIAL_HOLIDAY: bucket(), REST_DAY: bucket() };
  const carryRegular=bucket();
  let incomingResolved=0;
  const seen = new Set<string>();
  let stale = 0;
  for (const row of decisions) {
    const k = JSON.stringify([row.recordId, row.civilDate]);
    if (seen.has(k)) throw Error("Duplicate special decision");
    seen.add(k);
    if (row.state === "STALE") { stale++; continue; }
    const e = row.evidence;
    if (!e || e.scope.recordId !== row.recordId || e.scope.workDate !== row.workDate || e.civilDate !== row.civilDate || (!Object.hasOwn(special, e.dayKind) && e.dayKind!=="REGULAR") || !natural(e.candidateMilliseconds)) throw Error("Invalid special basis");
    const incoming = !!boundaryFirstDate && row.workDate < boundaryFirstDate;
    if((incoming&&!boundary)||(e.dayKind==="REGULAR"&&!incoming))throw Error("Regular carry outside scope");
    const b = e.dayKind==="REGULAR"?carryRegular:special[e.dayKind];
    if (row.state === "UNDECIDED") {
      if (row.decision) throw Error("Unexpected decision");
      b.pending += e.candidateMilliseconds;
      continue;
    }
    const d = row.decision;
    if (!d || d.reviewerUserId === d.employeeUserId || !Number.isFinite(+d.decidedAt) || +d.decidedAt > Date.parse(summary.asOf) || d.recordId !== row.recordId || d.periodId !== e.scope.periodId || d.employeeUserId !== e.scope.employeeUserId || d.dayKind !== e.dayKind || d.candidateMilliseconds !== e.candidateMilliseconds || d.workDate.toISOString().slice(0,10) !== row.workDate || d.civilDate.toISOString().slice(0,10) !== row.civilDate) throw Error("Invalid recorded scope");
    const selected = validateSpecialOvertimeSelection(e,d.evidenceKey,parseSelectedIntervals(d.selectedIntervals));
    if (selected.selectedMilliseconds !== d.selectedMilliseconds || selected.selectedNetMilliseconds !== d.selectedNetMilliseconds || selected.selectedNightNetMilliseconds !== d.selectedNightNetMilliseconds) throw Error("Invalid recorded durations");
    b.approved += selected.selectedMilliseconds;
    // Only the database caller may supply the exact incoming scope total.
    if(incoming) incomingResolved+=e.candidateMilliseconds;
    b.rejected += selected.unselectedMilliseconds;
    b.approvedNet += selected.selectedNetMilliseconds;
    b.approvedNightNet += selected.selectedNightNetMilliseconds;
  }
  const blockers: string[] = [];
  if (!summary.periodElapsed || summary.notElapsedRecords || summary.notElapsedIssueCount || summary.origin.notElapsedDays) blockers.push("PERIOD_NOT_ELAPSED");
  if (summary.reviewIssueCount || summary.unresolvedRecords || summary.origin.unresolvedDays || stale) blockers.push("UNRESOLVED_EVIDENCE");
  const totals = { paidPresence: 0, netWork: 0, actualNightNetWork: 0, allocatedRegular: 0, allocatedOvertime: 0, allocatedRejected: 0, specialApproved: 0, specialRejected: 0, specialPending: 0, specialApprovedNightNet: 0, unclassifiedOutside: 0 };
  for (const kind of kinds) {
    const b = summary.civil[kind];
    const s = kind === "REGULAR" ? carryRegular : special[kind];
    if (!Object.values(b).every(natural) || !Object.values(s).every(natural) || s.approvedNightNet > s.approvedNet || s.approvedNet > s.approved || (s.pending !== (kind==="REGULAR" ? (summary.carryRegularPending??0) : summary.specialPending[kind]))) throw Error("Inconsistent candidate");
    const allocated = b.allocatedRegular+b.allocatedOvertime+b.allocatedRejected+b.allocationPending+b.allocationUnresolved+b.allocationRemainder;
    const ordinary = kind === "REGULAR" ? summary.origin.compensated+summary.ordinary.approved+summary.ordinary.rejected+summary.ordinary.pending : 0;
    const classified = allocated+ordinary+s.approved+s.rejected+s.pending;
    if (!natural(classified) || classified > b.outsideDutyPresence) throw Error("Outside duty double count");
    totals.unclassifiedOutside += b.outsideDutyPresence-classified;
    totals.paidPresence += b.paidPresence; totals.netWork += b.netWork; totals.actualNightNetWork += b.nightNetWork;
    totals.allocatedRegular += b.allocatedRegular; totals.allocatedOvertime += b.allocatedOvertime; totals.allocatedRejected += b.allocatedRejected;
    if(kind!=="REGULAR"){totals.specialApproved += s.approved; totals.specialRejected += s.rejected; totals.specialPending += s.pending; totals.specialApprovedNightNet += s.approvedNightNet;}
    if (b.allocationPending || b.allocationUnresolved || b.allocationRemainder) blockers.push("ALLOCATION_UNRESOLVED_OR_FRACTIONAL");
    // A quantity-only allocation cannot determine which net night intervals were approved.
    if (!summary.quantityNightAmbiguity && b.nightNetWork && (b.allocatedOvertime || b.allocatedRegular)) blockers.push("QUANTITY_ONLY_NIGHT_ALLOCATION");
  }
  if (!Object.values(totals).every(natural)) throw Error("Invalid total");
  // Approved night is a subset of actual net night, not extra paid time.
  const exactQuantityNight=Object.values(summary.quantityNightExact??{}).reduce<number>((n,v)=>n+(v??0),0);
  const approvedNight=exactQuantityNight+totals.specialApprovedNightNet+carryRegular.approvedNightNet;
  if(!natural(approvedNight)||approvedNight>totals.actualNightNetWork)throw Error("Night double count");
  if (summary.ordinary.pending || totals.specialPending || carryRegular.pending) blockers.push("OVERTIME_PENDING");
  if (totals.unclassifiedOutside) blockers.push("UNCLASSIFIED_OUTSIDE");
  if (summary.quantityNightAmbiguity?.allocation) blockers.push("QUANTITY_ONLY_NIGHT_ALLOCATION");
  if (summary.quantityNightAmbiguity?.ordinary ?? (summary.ordinary.approved>0 && summary.civil.REGULAR.nightNetWork>0)) blockers.push("QUANTITY_ONLY_ORDINARY_NIGHT");
  const civilDuty=kinds.reduce((n,k)=>n+summary.civil[k].inDutyPresence,0);
  if (boundary) {
    if (!boundary.verified || boundary.originDuty!==summary.origin.inShiftPresence || boundary.civilDuty!==civilDuty || boundary.originDuty-boundary.outgoingDuty+boundary.incomingDuty!==boundary.civilDuty) blockers.push("ORIGIN_CIVIL_MISMATCH");
    if(!natural(incomingResolved)||incomingResolved>boundary.incomingOutside||!natural(boundary.outgoingResolved??0)||(boundary.outgoingResolved??0)>boundary.outgoingOutside)throw Error("Invalid carry reconciliation");
    if(boundary.incomingResolved!==undefined)throw Error("Unexpected pre-resolved incoming evidence");
    if(incomingResolved)boundary={...boundary,incomingResolved};
    if (boundary.incomingOutside!==incomingResolved||boundary.outgoingOutside!==(boundary.outgoingResolved??0)) blockers.push("CROSS_PERIOD_OUTSIDE_DUTY");
  } else if (summary.origin.inShiftPresence !== civilDuty) blockers.push("ORIGIN_CIVIL_MISMATCH");
  const approvedOvertime=summary.ordinary.approved+totals.allocatedOvertime+totals.specialApproved+carryRegular.approved;
  if (!natural(approvedOvertime)) throw Error("Invalid overtime total");
  // Preserve the historical evidence key for fully verified non-boundary months.
  const showBoundary=boundary&&(!boundary.verified||boundary.incomingDuty||boundary.outgoingDuty||boundary.incomingOutside||boundary.outgoingOutside||blockers.includes("ORIGIN_CIVIL_MISMATCH"));
  return {...(Object.values(carryRegular).some(Boolean)?{carryRegular}:{}),schemaVersion:1 as const, previewOnly:true as const, payrollIntegrated:false as const, asOf:summary.asOf, special, totals, blockers:[...new Set(blockers)].sort(), approvedOvertime, ...(showBoundary ? {boundary} : {})};
}
