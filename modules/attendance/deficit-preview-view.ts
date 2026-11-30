import { parseFinalCandidate } from "./monthly-final-candidate-view";
import { parseSpecialOptions, type SpecialOption } from "./special-overtime-view";
import { parseWorktimeCalendar, type WorktimeCalendar } from "./worktime-calendar-view";
import type { calculateDailyDeficit, calculateDeficitCompensation } from "./daily-deficit-policy";

import type { buildUnifiedMonthlyPreview } from "./monthly-work-unified-preview";
import type { buildMonthlyReconciliationReview } from "./monthly-reconciliation-review";

type Unified = ReturnType<typeof buildUnifiedMonthlyPreview>;
type Review = ReturnType<typeof buildMonthlyReconciliationReview>;
export const reconciliationLabels: Record<Review["issues"][number]["code"], string> = {
  DEFICIT_EVIDENCE: "شواهد کسری نامعتبر", PENDING_CORRECTION: "اصلاح تردد در انتظار بررسی", LEAVE_PRESENCE_CONFLICT: "تداخل حضور و مرخصی", LEAVE_RETURN_REVIEW: "بازگشت از مرخصی نیازمند بررسی", OVERLAPPING_LEAVE: "مرخصی متداخل", SCHEDULED_EVIDENCE: "شواهد شیفت نیازمند بررسی", STALE_OVERTIME: "تصمیم اضافه‌کاری نیازمند تطبیق مجدد", OVERTIME_REVIEW: "شواهد اضافه‌کاری نامعتبر", OVERTIME_UNDECIDED: "اضافه‌کاری عادی تعیین تکلیف نشده", UNSCHEDULED_EVIDENCE: "شواهد حضور بدون شیفت نامعتبر", ALLOCATION_PENDING: "حضور بدون شیفت تعیین تکلیف نشده", ALLOCATION_REVIEW: "تعیین تکلیف بدون شیفت نیازمند تطبیق", SPECIAL_REVIEW: "شواهد ساعات ویژه نامعتبر", SPECIAL_UNDECIDED: "اضافه‌کاری ویژه تعیین تکلیف نشده", CARRY_REVIEW: "انتقال بین دوره‌ها نیازمند بررسی", NOT_ELAPSED: "بازه هنوز پایان نیافته",
};

type Detail = ReturnType<typeof calculateDailyDeficit> & { compensation: ReturnType<typeof calculateDeficitCompensation> };
const compensationFields = ["eligibleOutside", "compensated", "remainingDeficit", "remainingCandidateOvertime", "excludedOutside"] as const;
const fields = ["required", "presence", "inShiftPresence", "approvedLeave", "outsideShiftPresence", "leavePresenceOverlap", "late", "early", "internalGap", "missedSegment", "uncovered"] as const;
export type PreviewRow = { workDate: string; reasons: string[] } & (
  { status: "CALCULATED" | "NO_OBLIGATION"; detail: Detail } |
  { status: "REVIEW_REQUIRED" | "NOT_ELAPSED"; detail: null });
export type DeficitPreview = { reviewSnapshotBasis?: {revision:number;evidenceKey:string} | null; finalCandidate?: ReturnType<typeof parseFinalCandidate> | null; asOf: string; rows: PreviewRow[]; periodStatus: string; specialOptions?: SpecialOption[] | null; calendar?: WorktimeCalendar | null; unified?: { summary: Unified; issues: Review["issues"] } | null };
export type PreviewEmployee = { userId: string; fullName: string; personnelCode: string | null; employmentStatus: string };
export type PreviewDirectory = { rows: PreviewEmployee[]; pagination: { page: number; total: number; pages: number } };
const invalid = () => new Error("اطلاعات پیش‌نمایش معتبر نیست؛ دوباره تلاش کنید.");
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
};
const natural = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === value;
}
/** Optional extension: older servers remain compatible; invalid new fields
 * are never presented as trusted zero or as final payroll. */
export function parseUnifiedWork(raw: unknown, reviewRaw: unknown, asOf: string): NonNullable<DeficitPreview["unified"]> {
  const s = object(raw), r = object(reviewRaw);
  if (s.schemaVersion !== 1 || s.previewOnly !== true || s.payrollIntegrated !== false || s.asOf !== asOf || typeof s.periodElapsed !== "boolean" || r.schemaVersion !== 1 || r.previewOnly !== true || r.asOf !== asOf) throw invalid();
  const fieldsAreNatural = (value: Record<string,unknown>, keys: readonly string[]) => keys.every(key => natural(value[key]));
  const originKeys = ["required","inShiftPresence","approvedLeave","rawDeficit","compensated","remainingDeficit","calculatedDays","noObligationDays","unresolvedDays","notElapsedDays"] as const;
  const origin = object(s.origin);
  if (!fieldsAreNatural(origin,originKeys)) throw invalid();
  const o = origin as Unified["origin"];
  if (o.required !== o.inShiftPresence+o.approvedLeave+o.rawDeficit || o.rawDeficit !== o.compensated+o.remainingDeficit || o.calculatedDays+o.noObligationDays+o.unresolvedDays+o.notElapsedDays > 35) throw invalid();
  if(s.carryRegularPending!==undefined&&!natural(s.carryRegularPending))throw invalid();
  const civil = object(s.civil), pending = object(s.specialPending), ordinary = object(s.ordinary);
  if (!fieldsAreNatural(ordinary,["approved","rejected","pending"]) || !fieldsAreNatural(pending,["FRIDAY","OFFICIAL_HOLIDAY","REST_DAY"])) throw invalid();
  for (const kind of ["REGULAR","FRIDAY","OFFICIAL_HOLIDAY","REST_DAY"] as const) {
    const b = object(civil[kind]);
    if (!fieldsAreNatural(b,["paidPresence","netWork","nightNetWork","inDutyPresence","outsideDutyPresence","allocatedRegular","allocatedOvertime","allocatedRejected","allocationPending","allocationUnresolved","allocationRemainder"])) throw invalid();
    const v = b as Unified["civil"][typeof kind];
    if (v.paidPresence !== v.inDutyPresence+v.outsideDutyPresence || v.nightNetWork > v.netWork || v.netWork > v.paidPresence || v.allocatedRegular+v.allocatedOvertime+v.allocatedRejected+v.allocationPending+v.allocationUnresolved+v.allocationRemainder > v.outsideDutyPresence || (kind !== "REGULAR" && (pending[kind] as number) > v.outsideDutyPresence)) throw invalid();
  }
  if(s.quantityNightAmbiguity!==undefined){
    const n=object(s.quantityNightAmbiguity);
    if(Object.keys(n).sort().join(",")!=="allocation,ordinary"||typeof n.allocation!=="boolean"||typeof n.ordinary!=="boolean")throw invalid();
    const legacyOrdinary=(ordinary.approved as number)>0&&(civil.REGULAR as Unified["civil"]["REGULAR"]).nightNetWork>0;
    const legacyAllocation=Object.values(civil as Unified["civil"]).some(b=>b.nightNetWork>0&&(b.allocatedRegular>0||b.allocatedOvertime>0));
    if((n.ordinary&&!legacyOrdinary)||(n.allocation&&!legacyAllocation))throw invalid();
  }
  if(s.quantityNightExact!==undefined){
    const n=object(s.quantityNightExact);
    const b=civil as Unified["civil"];
    const sum=(k:keyof Unified["civil"]["REGULAR"])=>Object.values(b).reduce((total,v)=>total+v[k],0);
    const caps={ordinary:Math.min(ordinary.approved as number,b.REGULAR.nightNetWork),allocatedRegular:sum("allocatedRegular"),allocatedOvertime:sum("allocatedOvertime")};
    if(Object.keys(n).sort().join(",")!=="allocatedOvertime,allocatedRegular,ordinary"||!Object.entries(caps).every(([k,cap])=>{const v=n[k];return v===null||(natural(v)&&v<=cap);})||!Object.values(n).some(v=>natural(v)&&v>0))throw invalid();
    const known=Object.values(n).reduce<number>((total,v)=>total+(natural(v)?v:0),0);
    if(!natural(known)||known>sum("nightNetWork"))throw invalid();
    const ambiguity=s.quantityNightAmbiguity as Unified["quantityNightAmbiguity"];
    const ordinaryBlocked=ambiguity?.ordinary??((ordinary.approved as number)>0&&b.REGULAR.nightNetWork>0);
    const allocationBlocked=ambiguity?.allocation??Object.values(b).some(v=>v.nightNetWork>0&&(v.allocatedRegular>0||v.allocatedOvertime>0));
    if(ordinaryBlocked!==(n.ordinary===null)||allocationBlocked!==(n.allocatedRegular===null||n.allocatedOvertime===null))throw invalid();
  }
  if (!fieldsAreNatural(s,["calculatedRecords","unresolvedRecords","notElapsedRecords","reviewIssueCount","notElapsedIssueCount"]) || !Array.isArray(r.issues)) throw invalid();
  const ids = new Set<string>();
  const issues = r.issues.map((rawIssue: unknown) => {
    const issue = object(rawIssue);
    if (typeof issue.code !== "string" || !Object.hasOwn(reconciliationLabels,issue.code) || !validDay(issue.workDate) || (issue.civilDate !== null && !validDay(issue.civilDate)) || (issue.recordId !== null && (typeof issue.recordId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(issue.recordId))) || !Array.isArray(issue.reasons) || !issue.reasons.every(v => typeof v === "string")) throw invalid();
    const key = JSON.stringify([issue.code,issue.workDate,issue.recordId,issue.civilDate]);
    if (ids.has(key)) throw invalid(); ids.add(key);
    return issue as Review["issues"][number];
  });
  const elapsed = issues.filter(i=>i.code === "NOT_ELAPSED").length;
  if (s.reviewIssueCount !== issues.length-elapsed || s.notElapsedIssueCount !== elapsed || r.reviewIssueCount !== s.reviewIssueCount || r.notElapsedIssueCount !== elapsed) throw invalid();
  return {summary:s as Unified,issues};
}
export function parseDeficitPreview(raw: unknown, periodId: string, employeeUserId: string): DeficitPreview {
  const envelope = object(raw);
  if (envelope.previewOnly !== true || envelope.periodId !== periodId || envelope.employeeUserId !== employeeUserId ||
      typeof envelope.periodStatus !== "string") throw invalid();
  const preview = object(envelope.deficitPreview);
  if (preview.schemaVersion !== 2 || preview.previewOnly !== true || typeof preview.asOf !== "string" ||
      !/(Z|[+-]\d\d:\d\d)$/.test(preview.asOf) || !Number.isFinite(Date.parse(preview.asOf)) ||
      !Array.isArray(preview.rows) || !preview.rows.length || preview.rows.length > 35) throw invalid();
  const dates = new Set<string>();
  const rows: PreviewRow[] = preview.rows.map((value: unknown) => {
    const row = object(value);
    if (!validDay(row.workDate) || dates.has(row.workDate) || !Array.isArray(row.reasons) ||
        !row.reasons.every((reason: unknown) => typeof reason === "string" && reason.trim().length > 0)) throw invalid();
    dates.add(row.workDate);
    const base = { workDate: row.workDate, reasons: row.reasons as string[] };
    if (row.status === "REVIEW_REQUIRED" || row.status === "NOT_ELAPSED") {
      if (row.detail !== null || (row.status === "REVIEW_REQUIRED" && !base.reasons.length)) throw invalid();
      return { ...base, status: row.status, detail: null };
    }
    if ((row.status !== "CALCULATED" && row.status !== "NO_OBLIGATION") || base.reasons.length) throw invalid();
    const detail = object(row.detail), ms = object(detail.milliseconds);
    if (!fields.every(key => natural(ms[key])) || !natural(detail.legacyUncoveredMinutes) ||
        !natural(detail.roundingOnlyMinutes) || detail.roundingOnlyMinutes > 1) throw invalid();
    const m = ms as Detail["milliseconds"];
    if (m.required !== m.inShiftPresence + m.approvedLeave + m.uncovered ||
        m.presence !== m.inShiftPresence + m.outsideShiftPresence ||
        m.uncovered !== m.late + m.early + m.internalGap + m.missedSegment || m.leavePresenceOverlap !== 0 ||
        detail.legacyUncoveredMinutes !== Math.ceil(m.uncovered / 60000) + detail.roundingOnlyMinutes ||
        (row.status === "NO_OBLIGATION" ? m.required !== 0 : m.required === 0)) throw invalid();
    const compensation = object(detail.compensation);
    if (!compensationFields.every(key => natural(compensation[key]))) throw invalid();
    const c = compensation as Detail["compensation"];
    if (c.eligibleOutside + c.excludedOutside !== m.outsideShiftPresence ||
        c.compensated !== Math.min(m.uncovered, c.eligibleOutside) ||
        c.remainingDeficit + c.compensated !== m.uncovered ||
        c.remainingCandidateOvertime + c.compensated !== c.eligibleOutside ||
        (row.status === "NO_OBLIGATION" && c.eligibleOutside !== 0)) throw invalid();
    return { ...base, status: row.status, detail: { milliseconds: m, compensation: c, legacyUncoveredMinutes: detail.legacyUncoveredMinutes, roundingOnlyMinutes: detail.roundingOnlyMinutes } };
  });
  const result: DeficitPreview = { asOf: preview.asOf, periodStatus: envelope.periodStatus, rows: rows.sort((a,b) => a.workDate.localeCompare(b.workDate)) };
  if ("specialOvertimeDecisionPreview" in envelope) {
    try { result.specialOptions = parseSpecialOptions(envelope.specialOvertimeDecisionPreview, periodId, employeeUserId); } catch { result.specialOptions = null; }
  }
  if ("calendarPreview" in envelope) {
    try { result.calendar = parseWorktimeCalendar(envelope.calendarPreview); if (result.calendar.days.length !== result.rows.length || result.calendar.days.some((d,i)=>d.date!==result.rows[i].workDate)) throw invalid(); }
    catch { result.calendar = null; }
  }
  if ("unifiedWorkPreview" in envelope) {
    try { result.unified = parseUnifiedWork(envelope.unifiedWorkPreview,envelope.reconciliationReview,preview.asOf); }
    catch { result.unified = null; }
  }
  if ("finalCandidate" in envelope && result.unified) {
    try { result.finalCandidate = parseFinalCandidate(envelope.finalCandidate, result.unified.summary); }
    catch { result.finalCandidate = null; }
  }
  if ("reviewSnapshotBasis" in envelope && result.finalCandidate && !result.finalCandidate.blockers.length) {
    try { const b=object(envelope.reviewSnapshotBasis); if(!natural(b.revision)||b.revision<1||typeof b.evidenceKey!=="string"||! /^[a-f0-9]{64}$/.test(b.evidenceKey))throw invalid(); result.reviewSnapshotBasis={revision:b.revision,evidenceKey:b.evidenceKey}; }
    catch { result.reviewSnapshotBasis=null; }
  }
  return result;
}
export function parsePreviewDirectory(raw: unknown, expectedPage: number): PreviewDirectory {
  const value = object(raw), p = object(value.pagination);
  if (p.page !== expectedPage || p.pageSize !== 20 || !natural(p.total) || !natural(p.pages) || p.pages !== Math.ceil(p.total / 20) ||
      !Array.isArray(value.rows) || value.rows.length > 20 || value.rows.length > p.total) throw invalid();
  const ids = new Set<string>();
  const rows = value.rows.map((rawRow: unknown): PreviewEmployee => {
    const row = object(rawRow);
    if (typeof row.userId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(row.userId) || ids.has(row.userId) ||
        typeof row.fullName !== "string" || (row.personnelCode !== null && typeof row.personnelCode !== "string") ||
        typeof row.employmentStatus !== "string") throw invalid();
    ids.add(row.userId);
    return { userId: row.userId, fullName: row.fullName, personnelCode: row.personnelCode, employmentStatus: row.employmentStatus };
  });
  return { rows, pagination: { page: expectedPage, total: p.total, pages: p.pages } };
}
/** Sum only computed days; never report a missing day as zero absence. */
export function summarizeDeficitPreview(rows: readonly PreviewRow[]) {
  const result = { calculated: 0, noObligation: 0, pending: 0, review: 0, uncovered: 0, late: 0, early: 0, internalGap: 0, missedSegment: 0, eligibleOutside: 0, compensated: 0, remainingDeficit: 0, remainingCandidateOvertime: 0, excludedOutside: 0 };
  for (const row of rows) {
    if (row.status === "REVIEW_REQUIRED") { result.review++; continue; }
    if (row.status === "NOT_ELAPSED") { result.pending++; continue; }
    if (row.status === "NO_OBLIGATION") { result.noObligation++; continue; }
    if (!row.detail) throw invalid();
    result.calculated++;
    for (const key of ["uncovered", "late", "early", "internalGap", "missedSegment"] as const) result[key] += row.detail.milliseconds[key];
    for (const key of compensationFields) result[key] += row.detail.compensation[key];
  }
  return result;
}
export function exactDurationLabel(ms: number): string {
  const hours = Math.floor(ms / 3600000), minutes = Math.floor(ms / 60000) % 60, seconds = Math.floor(ms / 1000) % 60;
  return `${hours}:${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}${ms % 1000 ? `.${String(ms % 1000).padStart(3,"0")}` : ""}`;
}
