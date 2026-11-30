import { calculateAttendance } from "./attendance-calculator";
import { classifyUnscheduledPremiumPresence, type ScheduledPremiumSlice } from "./scheduled-premium-policy";
import { verifyStoredAllocation, type AllocationRecord } from "./monthly-allocation-policy";
import { allocationPresence, type AllocationDayKind, type AllocatedDay } from "./work-allocation-policy";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";
import { normalizeWorkIntervals, type MinuteInterval } from "./monthly-work-policy";

const MINUTE = 60000;
type AllocationState = "PENDING" | "RECORDED" | "REVIEW_REQUIRED";
export type UnscheduledPremiumRow = {
  recordId: string;
  workDate: string;
  status: "CALCULATED" | "REVIEW_REQUIRED" | "NOT_ELAPSED";
  reasons: string[];
  slices: (ScheduledPremiumSlice & {
    allocationStatus: AllocationState;
    allocation: AllocatedDay | null;
    /** Existing decisions contain quantities, not actual approved intervals. */
    approvedNightNetWork: null;
    /** Fractional milliseconds not covered by the whole-minute allocation. */
    unallocatableRemainder: number;
  })[] | null;
};

/** Diagnostic only. Raw night is actual net work, not approved night pay.
 * Existing zero-duty allocations are revalidated without altering them. */
export function previewUnscheduledPremium(input: {
  record: AllocationRecord;
  employeeUserId: string;
  netWork: readonly MinuteInterval[];
  periodStartsAt: Date;
  periodEndsAt: Date;
  asOf: Date;
  classify: (date: string) => AllocationDayKind;
  hasConflict: boolean;
}): UnscheduledPremiumRow {
  const {record} = input;
  const base = {recordId:record.id,workDate:record.workDate};
  const review = (reason: string): UnscheduledPremiumRow => ({...base,status:"REVIEW_REQUIRED",reasons:[reason],slices:null});
  if (input.hasConflict || !record.scheduleConsistent || record.hasPendingCorrection ||
      !["COMPLETED","PENDING_REVIEW","APPROVED"].includes(record.status)) return review("شواهد حضور بدون شیفت نیازمند بررسی است");
  try {
    const calculation = calculateAttendance({punches:record.punches,requiredMinutes:0});
    if (!calculation.isComplete || calculation.requiresReview || !calculation.presenceIntervals.length || !Number.isFinite(+input.asOf)) throw new Error("Invalid attendance evidence");
    if (calculation.presenceIntervals.some(i=>Date.parse(i.endAt)>+input.asOf)) return {...base,status:"NOT_ELAPSED",reasons:[],slices:null};
    const netMilliseconds = normalizeWorkIntervals(input.netWork,true).reduce((sum,[a,b])=>sum+b-a,0);
    if (Math.floor(netMilliseconds/MINUTE)!==calculation.workedMinutes) throw new Error("Net work does not reconcile");
    const expected = allocationPresence(record.punches).map(d=>({...d,dayKind:input.classify(d.date)}));
    // Allocations are civil-day quantities: never transfer a full day's
    // allocation into a partial-day window, even if the minute floor matches.
    for (const d of expected) {
      const bounds = getTehranWorkDateBounds(new Date(`${d.date}T00:00:00Z`));
      if (+bounds.startsAt < +input.periodEndsAt && +bounds.endsAt > +input.periodStartsAt &&
          (+bounds.startsAt < +input.periodStartsAt || +bounds.endsAt > +input.periodEndsAt)) throw new Error("Partial civil day");
    }
    const slices = classifyUnscheduledPremiumPresence({paidPresence:calculation.presenceIntervals,netWork:input.netWork,
      periodStartsAt:input.periodStartsAt,periodEndsAt:input.periodEndsAt,classify:input.classify});
    let allocationStatus: AllocationState = "PENDING";
    let verified: AllocatedDay[] = [];
    if (record.status==="APPROVED" || record.workAllocation!=null || record.approvedAt || record.approvedByUserId) {
      try {
        if (record.approvedByUserId===input.employeeUserId || !record.approvedAt || !Number.isFinite(+record.approvedAt) || +record.approvedAt>+input.asOf ||
            !calculation.lastCheckOutAt || +record.approvedAt<+calculation.lastCheckOutAt) throw new Error("Invalid approval");
        verified=verifyStoredAllocation(record,expected);
        allocationStatus="RECORDED";
      } catch { allocationStatus="REVIEW_REQUIRED"; }
    }
    return {...base,status:"CALCULATED",reasons:allocationStatus==="REVIEW_REQUIRED"?["تعیین تکلیف ثبت‌شده با شواهد فعلی همخوان نیست"]:[],slices:slices.map(slice=>{
      const day=expected.find(d=>d.date===slice.civilDate);
      if (!day || day.dayKind!==slice.dayKind || day.availableMinutes!==Math.floor(slice.paidPresence/MINUTE)) throw new Error("Allocation capacity mismatch");
      return {...slice,allocationStatus,allocation:verified.find(d=>d.date===slice.civilDate)??null,approvedNightNetWork:null,
        unallocatableRemainder:slice.paidPresence-day.availableMinutes*MINUTE};
    })};
  } catch { return review("بازه، تقویم یا تردد بدون شیفت معتبر نیست"); }
}
