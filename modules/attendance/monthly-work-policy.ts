/** Pure monthly attendance policy. No database writes or side effects. */
export type MinuteInterval = { startAt: string; endAt: string };
export type MonthlyPeriodStatus = "OPEN" | "CALCULATING" | "PENDING_REVIEW" | "CLOSED" | "REOPENED";
export type DailyWorkInput = {
  required: MinuteInterval[];
  attendance: MinuteInterval[];
  approvedLeave: MinuteInterval[];
};
export type DailyWorkResult = {
  requiredMinutes: number;
  workedMinutes: number;
  leaveCoveredMinutes: number;
  coveredMinutes: number;
  uncoveredMinutes: number;
};
function parsed(value: string): number {
  const n = Date.parse(value);
  if (!Number.isFinite(n) || !/(Z|[+-]\d\d:\d\d)$/.test(value)) {
    throw new Error("Intervals require valid ISO timestamps with an explicit timezone");
  }
  return n;
}
type Range = [number, number];
const MINUTE = 60_000;

/** Half-open, sorted, disjoint intervals. Legacy monthly callers may union
 * overlapping duty; diagnostic callers must reject ambiguous obligations. */
export function normalizeWorkIntervals(items: readonly MinuteInterval[], allowSeconds = false, rejectOverlap = false): Range[] {
  const sorted = items.map(({startAt,endAt}): Range => {
    const start = parsed(startAt), end = parsed(endAt);
    if (end <= start || (!allowSeconds && (start % MINUTE !== 0 || end % MINUTE !== 0))) {
      throw new Error("Intervals must be positive and minute-aligned");
    }
    return [start,end];
  }).sort((a,b)=>a[0]-b[0]);
  const result: Range[] = [];
  for (const [start,end] of sorted) {
    const last = result.at(-1);
    if (last && start <= last[1]) {
      if (rejectOverlap && start < last[1]) throw new Error("Overlapping required intervals");
      last[1] = Math.max(last[1],end);
    } else result.push([start,end]);
  }
  return result;
}
function clip(items: readonly Range[], start: number, end: number): Range[] {
  return items.flatMap(([a,b]): Range[] => {
    const s = Math.max(a,start), e = Math.min(b,end);
    return s < e ? [[s,e]] : [];
  });
}
function duration(items: readonly Range[]): number {
  return items.reduce((sum,[a,b]) => sum + (b-a),0);
}
function subtract(items: readonly Range[], coverage: readonly Range[]): Range[] {
  const result: Range[] = [];
  for (const [a,b] of items) {
    let cursor = a;
    for (const [s,e] of clip(coverage,a,b)) {
      if (cursor < s) result.push([cursor,s]);
      cursor = Math.max(cursor,e);
    }
    if (cursor < b) result.push([cursor,b]);
  }
  return result;
}

/** Shared exact coverage for the daily diagnostic and monthly reducer.
 * Presence takes precedence over leave; overlap is reported independently.
 * No outside-shift compensation or overtime authorization is inferred. */
export function calculateExactDailyCoverage(input: DailyWorkInput, preciseAttendance = false, rejectOverlappingDuty = false) {
  const required = normalizeWorkIntervals(input.required,false,rejectOverlappingDuty);
  const presence = normalizeWorkIntervals(input.attendance,preciseAttendance);
  const leave = normalizeWorkIntervals(input.approvedLeave,preciseAttendance);
  const result = {
    required: duration(required), presence: duration(presence),
    inShiftPresence: 0, approvedLeave: 0, outsideShiftPresence: 0,
    leavePresenceOverlap: 0, late: 0, early: 0, internalGap: 0,
    missedSegment: 0, uncovered: 0,
  };
  for (const [a,b] of required) {
    const attended = clip(presence,a,b);
    const missed = subtract([[a,b]],attended);
    const excused = clip(leave,a,b);
    const unexcused = subtract(missed,excused);
    const worked = duration(attended), uncovered = duration(unexcused);
    const leaveCovered = b-a-worked-uncovered;
    result.inShiftPresence += worked;
    result.approvedLeave += leaveCovered;
    result.leavePresenceOverlap += duration(excused)-leaveCovered;
    result.uncovered += uncovered;
    if (!attended.length) {
      result.missedSegment += uncovered;
      continue;
    }
    const first = attended[0][0], last = attended[attended.length-1][1];
    result.late += duration(clip(unexcused,a,first));
    result.early += duration(clip(unexcused,last,b));
    result.internalGap += duration(clip(unexcused,first,last));
  }
  result.outsideShiftPresence = result.presence-result.inShiftPresence;
  if (Object.values(result).some(n => !Number.isSafeInteger(n) || n < 0) ||
      result.required !== result.inShiftPresence+result.approvedLeave+result.uncovered ||
      result.uncovered !== result.late+result.early+result.internalGap+result.missedSegment) {
    throw new Error("Inconsistent deficit allocation");
  }
  return result;
}

/** Preserve the existing conservative integer-minute totals, including
 * independent flooring of presence and leave. Do not round deficit buckets. */
export function roundDailyCoverage(exact: ReturnType<typeof calculateExactDailyCoverage>): DailyWorkResult {
  const requiredMinutes = exact.required/MINUTE;
  const workedMinutes = Math.floor(exact.inShiftPresence/MINUTE);
  const leaveCoveredMinutes = Math.floor(exact.approvedLeave/MINUTE);
  const coveredMinutes = workedMinutes+leaveCoveredMinutes;
  return {requiredMinutes,workedMinutes,leaveCoveredMinutes,coveredMinutes,
    uncoveredMinutes: Math.max(0,requiredMinutes-coveredMinutes)};
}
export function calculateDailyWork(input: DailyWorkInput, preciseAttendance = false): DailyWorkResult {
  return roundDailyCoverage(calculateExactDailyCoverage(input,preciseAttendance));
}
export function monthlyLeaveBalance(openingMinutes:number,creditMinutes:number,usedMinutes:number):number {
  for(const n of [openingMinutes,creditMinutes,usedMinutes]) if(!Number.isSafeInteger(n)) throw new Error("Minute amounts must be safe integers");
  if(creditMinutes<0||usedMinutes<0) throw new Error("Credit and usage cannot be negative");
  return openingMinutes+creditMinutes-usedMinutes;
}
export function mayCloseMonthlyPeriod(input:{status:MonthlyPeriodStatus;actorIsHrApprover:boolean;unresolvedCount:number;calculationComplete:boolean}):boolean {
  return input.status==="PENDING_REVIEW" && input.actorIsHrApprover &&
    Number.isSafeInteger(input.unresolvedCount) && input.unresolvedCount===0 && input.calculationComplete;
}
/** The period is named by Jalali year and month, not Gregorian month. */
export function jalaliMonthKey(year:number,month:number):string {
  if(!Number.isInteger(year)||year<1||!Number.isInteger(month)||month<1||month>12) throw new Error("Invalid Jalali period");
  return `${year}-${String(month).padStart(2,"0")}`;
}
