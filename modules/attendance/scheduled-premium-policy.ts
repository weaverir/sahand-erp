import { normalizeWorkIntervals, type MinuteInterval } from "./monthly-work-policy";
import { splitPresenceByTehranDate } from "./holiday-attendance-split";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";
import { allocationDayKind, type AllocationDayKind } from "./work-allocation-policy";

const MINUTE = 60_000;
type Range = [number, number];
type Kind = AllocationDayKind;
export type ScheduledPremiumSlice = {
  civilDate: string;
  dayKind: Kind;
  /** Exact milliseconds; presence includes paid rest. Outside duty is not approved overtime. */
  paidPresence: number;
  inDutyPresence: number;
  outsideDutyPresence: number;
  netWork: number;
  nightNetWork: number;
  nightInDutyNetWork: number;
  nightOutsideDutyNetWork: number;
};
export type ScheduledPremiumRow = {
  recordId: string;
  workDate: string;
  status: "CALCULATED" | "REVIEW_REQUIRED" | "NOT_ELAPSED";
  reasons: string[];
  slices: ScheduledPremiumSlice[] | null;
};

function intersection(left: readonly Range[], right: readonly Range[]): Range[] {
  const result: Range[] = [];
  for (const [a,b] of left) for (const [c,d] of right) {
    const start = Math.max(a,c), end = Math.min(b,d);
    if (start < end) result.push([start,end]);
  }
  return result;
}
const duration = (ranges: readonly Range[]) => ranges.reduce((sum,[a,b]) => sum+b-a,0);
const iso = (ranges: readonly Range[]) => ranges.map(([a,b]) => ({startAt:new Date(a).toISOString(),endAt:new Date(b).toISOString()}));

/** Classify actual civil dates, never infer day kind from the shift's origin.
 * The caller must supply validated calendar and explicit schedule evidence. */
export function scheduledPremiumDayKind(date: string, input: {
  isHoliday: boolean; explicitRest: boolean; scheduleKnown: boolean;
}): Kind {
  const kind = allocationDayKind(date,input.isHoliday,input.explicitRest);
  if (kind === "REGULAR" && !input.scheduleKnown) throw new Error("Missing civil-day schedule evidence");
  return kind;
}

/** Read-only scheduled record diagnostic. All durations are exact milliseconds.
 * Supported modern Tehran dates (fixed +03:30 since 1402). The required
 * intervals belong to THIS record's origin, even on the next civil date.
 * Compensation and approvals stay separate, never infer an overtime award. */
type PremiumPresenceInput = {
  paidPresence: readonly MinuteInterval[];
  netWork: readonly MinuteInterval[];
  required: readonly MinuteInterval[];
  periodStartsAt: Date;
  periodEndsAt: Date;
  classify: (civilDate: string) => Kind;
};

export function classifyScheduledPremiumPresence(input: PremiumPresenceInput): ScheduledPremiumSlice[] {
  if (!input.required.length) throw new Error("Missing scheduled duty");
  return classifyPremiumPresence(input);
}

/** Zero-duty diagnostic only: no new obligation and no overtime award. */
export function classifyUnscheduledPremiumPresence(input: Omit<PremiumPresenceInput, "required">): ScheduledPremiumSlice[] {
  return classifyPremiumPresence({ ...input, required: [] });
}

function classifyPremiumPresence(input: PremiumPresenceInput): ScheduledPremiumSlice[] {
  const from = +input.periodStartsAt, to = +input.periodEndsAt;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || from < Date.UTC(2023,2,22) || to-from > 35*86400000) throw new Error("Invalid modern Tehran period");
  const paid = normalizeWorkIntervals(input.paidPresence,true);
  const net = normalizeWorkIntervals(input.netWork,true);
  const duty = normalizeWorkIntervals(input.required,false,true);
  if (!paid.length || paid.some(([a,b]) => b-a > 2*86400000) ||
      duration(intersection(net,paid)) !== duration(net)) throw new Error("Invalid scheduled presence evidence");
  const clipped = intersection(paid,[[from,to]]);
  const rows = [...splitPresenceByTehranDate(iso(clipped),true)].sort(([a],[b])=>a.localeCompare(b)).map(([civilDate,pieces]) => {
    const dayKind = input.classify(civilDate);
    if (!["REGULAR","OFFICIAL_HOLIDAY","FRIDAY","REST_DAY"].includes(dayKind)) throw new Error("Invalid civil-day classification");
    const p = normalizeWorkIntervals(pieces,true);
    const n = intersection(net,p);
    const bounds = getTehranWorkDateBounds(new Date(`${civilDate}T00:00:00Z`));
    const start = +bounds.startsAt, end = +bounds.endsAt;
    const night = intersection(n,[[start,start+360*MINUTE],[start+1320*MINUTE,end]]);
    const paidPresence = duration(p), inDutyPresence = duration(intersection(p,duty));
    const nightNetWork = duration(night), nightInDutyNetWork = duration(intersection(night,duty));
    return {civilDate,dayKind,paidPresence,inDutyPresence,outsideDutyPresence:paidPresence-inDutyPresence,
      netWork:duration(n),nightNetWork,nightInDutyNetWork,nightOutsideDutyNetWork:nightNetWork-nightInDutyNetWork};
  });
  if (rows.reduce((sum,r)=>sum+r.paidPresence,0)!==duration(clipped)) throw new Error("Civil presence does not reconcile");
  return rows;
}
