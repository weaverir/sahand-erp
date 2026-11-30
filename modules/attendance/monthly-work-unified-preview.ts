import type { previewDailyDeficits } from "./daily-deficit-policy";
import type { reconcileScheduledPremium } from "./scheduled-premium-reconciliation";
import type { ScheduledPremiumRow, ScheduledPremiumSlice } from "./scheduled-premium-policy";
import type { UnscheduledPremiumRow } from "./unscheduled-premium-policy";
import type { SpecialOvertimeRow } from "./special-overtime-evidence";
import type { buildMonthlyReconciliationReview } from "./monthly-reconciliation-review";

const kinds = ["REGULAR", "FRIDAY", "OFFICIAL_HOLIDAY", "REST_DAY"] as const;
const minute = 60_000;
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
function sumInto<T extends object, K extends keyof T>(target: T, key: K, value: number) {
  const current = target[key];
  if (typeof current !== "number" || !natural(value) || !natural(current + value)) throw new Error("Invalid monthly duration");
  Object.assign(target, { [key]: current + value });
}
/** Tight bounds for the intersection of a paid quantity and net night.
 * No ordering or selection of intervals is assumed. Only a unique value
 * is transferable; a null is intentionally not a zero. */
export function exactQuantityNight(paid: number, night: number, selected: number): number | null {
  if (![paid,night,selected].every(natural) || night>paid || selected>paid) throw Error("Invalid night capacity");
  const lower=Math.max(0,selected-(paid-night)), upper=Math.min(selected,night);
  return lower===upper?lower:null;
}
function addExact(a:number|null,b:number|null):number|null {
  if(a===null||b===null)return null;
  if(!natural(a+b))throw Error("Invalid exact night total");
  return a+b;
}
const civilBucket = () => ({ paidPresence: 0, netWork: 0, nightNetWork: 0, inDutyPresence: 0, outsideDutyPresence: 0, allocatedRegular: 0, allocatedOvertime: 0, allocatedRejected: 0, allocationPending: 0, allocationUnresolved: 0, allocationRemainder: 0 });

/** A single READ-ONLY view of the existing diagnostics. Work-date obligation
 * and civil-date presence are separate ledgers; neither is a payroll total.
 * Quantity-only night totals are emitted only when uniquely determined. */
export function buildUnifiedMonthlyPreview(input: {
  asOf: Date; deficits: ReturnType<typeof previewDailyDeficits>["rows"];
  scheduled: readonly ScheduledPremiumRow[]; unscheduled: readonly UnscheduledPremiumRow[];
  ordinary: ReturnType<typeof reconcileScheduledPremium>["rows"];
  special: readonly SpecialOvertimeRow[];
  review: ReturnType<typeof buildMonthlyReconciliationReview>;
  periodEndsAt: Date;
}) {
  if (!Number.isFinite(+input.asOf) || !Number.isFinite(+input.periodEndsAt) || input.review.asOf !== input.asOf.toISOString()) throw new Error("Invalid preview time");
  const origin = { required: 0, inShiftPresence: 0, approvedLeave: 0, rawDeficit: 0, compensated: 0, remainingDeficit: 0, calculatedDays: 0, noObligationDays: 0, unresolvedDays: 0, notElapsedDays: 0 };
  const dates = new Set<string>();
  for (const row of input.deficits) {
    if (dates.has(row.workDate)) throw new Error("Duplicate origin day");
    dates.add(row.workDate);
    if (row.status === "REVIEW_REQUIRED") { origin.unresolvedDays++; continue; }
    if (row.status === "NOT_ELAPSED") { origin.notElapsedDays++; continue; }
    if (!row.detail) throw new Error("Missing origin evidence");
    const m = row.detail.milliseconds, c = row.detail.compensation;
    if (m.required !== m.inShiftPresence + m.approvedLeave + m.uncovered || m.uncovered !== c.compensated + c.remainingDeficit || c.compensated !== Math.min(m.uncovered,c.eligibleOutside)) throw new Error("Origin conservation failed");
    if (row.status === "CALCULATED") origin.calculatedDays++; else origin.noObligationDays++;
    for (const key of ["required","inShiftPresence","approvedLeave"] as const) sumInto(origin,key,m[key]);
    sumInto(origin,"rawDeficit",m.uncovered); sumInto(origin,"compensated",c.compensated); sumInto(origin,"remainingDeficit",c.remainingDeficit);
  }
  const civil = { REGULAR: civilBucket(), FRIDAY: civilBucket(), OFFICIAL_HOLIDAY: civilBucket(), REST_DAY: civilBucket() };
  const ids = new Set<string>();
  let unresolvedRecords = 0, notElapsedRecords = 0, calculatedRecords = 0;
  function record(row: ScheduledPremiumRow | UnscheduledPremiumRow) {
    if (ids.has(row.recordId)) throw new Error("Duplicate civil record");
    ids.add(row.recordId);
    if (row.status === "REVIEW_REQUIRED") { unresolvedRecords++; return false; }
    if (row.status === "NOT_ELAPSED") { notElapsedRecords++; return false; }
    if (!row.slices) throw new Error("Missing civil evidence");
    calculatedRecords++; return true;
  }
  function slice(s: ScheduledPremiumSlice, seen: Set<string>) {
    if (![s.paidPresence,s.inDutyPresence,s.outsideDutyPresence,s.netWork,s.nightNetWork,s.nightInDutyNetWork,s.nightOutsideDutyNetWork].every(natural)||s.nightInDutyNetWork>s.inDutyPresence||s.nightOutsideDutyNetWork>s.outsideDutyPresence||!kinds.includes(s.dayKind) || seen.has(s.civilDate) || !dates.has(s.civilDate) || s.paidPresence !== s.inDutyPresence + s.outsideDutyPresence || s.netWork > s.paidPresence || s.nightNetWork > s.netWork || s.nightNetWork !== s.nightInDutyNetWork+s.nightOutsideDutyNetWork) throw new Error("Invalid civil slice");
    seen.add(s.civilDate);
    const bucket = civil[s.dayKind];
    for (const key of ["paidPresence","netWork","nightNetWork","inDutyPresence","outsideDutyPresence"] as const) sumInto(bucket,key,s[key]);
    return bucket;
  }
  for (const row of input.scheduled) if (record(row)) { const seen = new Set<string>(); for (const s of row.slices!) slice(s,seen); }
  let allocatedRegularNight:number|null=0, allocatedOvertimeNight:number|null=0;
  for (const row of input.unscheduled) if (record(row)) {
    const seen = new Set<string>();
    for (const s of row.slices!) {
      if (s.inDutyPresence !== 0) throw new Error("Unscheduled duty");
      const b = slice(s,seen);
      if (s.allocationStatus === "RECORDED") {
        const a = s.allocation;
        if (!a || a.date !== s.civilDate || a.dayKind !== s.dayKind || ![a.availableMinutes,a.regularMinutes,a.overtimeMinutes,a.rejectedMinutes,s.unallocatableRemainder].every(natural) || a.regularMinutes+a.overtimeMinutes+a.rejectedMinutes !== a.availableMinutes || a.availableMinutes*minute+s.unallocatableRemainder !== s.paidPresence || s.unallocatableRemainder >= minute) throw new Error("Invalid recorded allocation");
        // The fractional remainder is part of the paid universe but not selected.
        allocatedRegularNight=addExact(allocatedRegularNight,exactQuantityNight(s.paidPresence,s.nightNetWork,a.regularMinutes*minute));
        allocatedOvertimeNight=addExact(allocatedOvertimeNight,exactQuantityNight(s.paidPresence,s.nightNetWork,a.overtimeMinutes*minute));
        sumInto(b,"allocatedRegular",a.regularMinutes*minute); sumInto(b,"allocatedOvertime",a.overtimeMinutes*minute); sumInto(b,"allocatedRejected",a.rejectedMinutes*minute); sumInto(b,"allocationRemainder",s.unallocatableRemainder);
      } else if (s.allocationStatus === "PENDING") sumInto(b,"allocationPending",s.paidPresence);
      else sumInto(b,"allocationUnresolved",s.paidPresence);
    }
  }
  const ordinary = { approved: 0, rejected: 0, pending: 0 };
  const ordinaryDates = new Set<string>();
  let ordinaryNight:number|null=0;
  for (const row of input.ordinary) {
    if (ordinaryDates.has(row.workDate)) throw new Error("Duplicate ordinary decision");
    ordinaryDates.add(row.workDate);
    if (row.status !== "RECORDED" && row.status !== "UNDECIDED") continue;
    const d = row.detail;
    if (!dates.has(row.workDate) || !d || d.rawOutsideDuty !== d.compensated+d.approvedOrdinaryOvertime+d.rejectedOrdinaryOvertime+d.pendingOrdinaryOvertime+d.excludedOutsideDuty || (row.status === "RECORDED" ? d.pendingOrdinaryOvertime !== 0 : d.approvedOrdinaryOvertime !== 0 || d.rejectedOrdinaryOvertime !== 0)) throw new Error("Invalid ordinary reconciliation");
    if(d.approvedOrdinaryOvertime>0){
      const relevant=input.scheduled.filter(r=>r.workDate===row.workDate);
      // All eligible ordinary paid intervals are a subset of these civil
      // regular outside-duty slices. Bounds on this superset remain safe even
      // when compensation or excluded time has no exact interval attribution.
      if(!relevant.length||relevant.some(r=>r.status!=="CALCULATED"||!r.slices))throw Error("Missing ordinary night evidence");
      else {
        const regular=relevant.flatMap(r=>r.slices!).filter(s=>s.dayKind==="REGULAR");
        const paid=regular.reduce((n,s)=>n+s.outsideDutyPresence,0), night=regular.reduce((n,s)=>n+s.nightOutsideDutyNetWork,0);
        ordinaryNight=addExact(ordinaryNight,exactQuantityNight(paid,night,d.approvedOrdinaryOvertime));
      }
    }
    sumInto(ordinary,"approved",d.approvedOrdinaryOvertime); sumInto(ordinary,"rejected",d.rejectedOrdinaryOvertime); sumInto(ordinary,"pending",d.pendingOrdinaryOvertime);
  }
  const specialPending = { FRIDAY: 0, OFFICIAL_HOLIDAY: 0, REST_DAY: 0 };
  let carryRegularPending = 0;
  const specialIds = new Set<string>();
  for (const row of input.special) {
    if (specialIds.has(row.recordId)) throw new Error("Duplicate special evidence");
    specialIds.add(row.recordId);
    if (row.status !== "EVIDENCE_READY") continue;
    if (!row.evidence?.length || !ids.has(row.recordId)) throw new Error("Missing special evidence");
    const seen = new Set<string>();
    for (const e of row.evidence) {
      if (e.scope.recordId !== row.recordId || e.scope.workDate !== row.workDate || seen.has(e.civilDate) || !dates.has(e.civilDate) || (!Object.hasOwn(specialPending,e.dayKind) && !(e.dayKind==="REGULAR" && !dates.has(row.workDate)))) throw new Error("Invalid special scope");
      seen.add(e.civilDate);
      if(e.dayKind==="REGULAR") { if(!natural(e.candidateMilliseconds)||!natural(carryRegularPending+e.candidateMilliseconds))throw Error("Invalid carry capacity");carryRegularPending+=e.candidateMilliseconds; }
      else sumInto(specialPending,e.dayKind,e.candidateMilliseconds);
    }
  }
  for (const kind of ["FRIDAY","OFFICIAL_HOLIDAY","REST_DAY"] as const) if (specialPending[kind] > civil[kind].outsideDutyPresence) throw new Error("Special capacity exceeded");
  if(carryRegularPending>civil.REGULAR.outsideDutyPresence)throw Error("Carry capacity exceeded");
  const legacyAllocationNight=kinds.some(k=>civil[k].nightNetWork>0&&(civil[k].allocatedRegular>0||civil[k].allocatedOvertime>0));
  const legacyOrdinaryNight=ordinary.approved>0&&civil.REGULAR.nightNetWork>0;
  const quantityNightAmbiguity={ordinary:ordinaryNight===null,allocation:allocatedRegularNight===null||allocatedOvertimeNight===null};
  const quantityNightExact={ordinary:ordinaryNight,allocatedRegular:allocatedRegularNight,allocatedOvertime:allocatedOvertimeNight};
  // Keep the legacy shape for cases with no newly proven nonzero night time.
  const showExact=Object.values(quantityNightExact).some(v=>v!==null&&v>0);
  // Keep existing evidence keys for months where the decision is unchanged.
  const refinedNight=quantityNightAmbiguity.ordinary!==legacyOrdinaryNight||quantityNightAmbiguity.allocation!==legacyAllocationNight;
  return { ...(showExact?{quantityNightExact}:{}), ...(refinedNight?{quantityNightAmbiguity}:{}), ...(carryRegularPending?{carryRegularPending}:{}), schemaVersion: 1 as const, previewOnly: true as const, payrollIntegrated: false as const, asOf: input.asOf.toISOString(),
    periodElapsed: +input.periodEndsAt <= +input.asOf, origin, civil, ordinary, specialPending, calculatedRecords, unresolvedRecords, notElapsedRecords,
    reviewIssueCount: input.review.reviewIssueCount, notElapsedIssueCount: input.review.notElapsedIssueCount };
}
