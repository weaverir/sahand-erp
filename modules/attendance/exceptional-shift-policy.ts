import { buildTehranShiftInterval } from "./weekly-shift-time";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";
import type { HolidayEvidence } from "./required-shift-policy";

export type ExceptionalShiftEvidence = { id: string; employeeAssignmentId: string; workDate: Date; startsAt: Date; endsAt: Date; mandatory: boolean; status: string; reviewedAt: Date | null; reviewedByUserId: string | null };

/** Explicit official holidays are never silently converted to regular days by a template. */
export function isExceptionalDay(date: Date, holiday?: HolidayEvidence): boolean {
  return holiday?.isHoliday === true || holiday?.isWorkingDayOverride === false ||
    (date.getUTCDay() === 5 && holiday?.isWorkingDayOverride !== true);
}
export function exceptionalInterval(row: ExceptionalShiftEvidence, date: Date) {
  const bounds = getTehranWorkDateBounds(date);
  const a = row.startsAt.getTime(), b = row.endsAt.getTime();
  if (row.workDate.getTime() !== date.getTime() || row.status !== "APPROVED" || !row.reviewedByUserId ||
      !row.reviewedAt || !Number.isFinite(row.reviewedAt.getTime()) || row.reviewedAt.getTime() >= bounds.startsAt.getTime() ||
      !Number.isFinite(a) || !Number.isFinite(b) || a % 60000 || b % 60000 || a < bounds.startsAt.getTime() || b > bounds.endsAt.getTime() || b <= a || typeof row.mandatory !== "boolean") throw new Error("شواهد شیفت استثنایی نامعتبر است");
  return { startsAt: row.startsAt, endsAt: row.endsAt, requiredMinutes: (b-a)/60000 };
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("اطلاعات نامعتبر است");
  return value as Record<string, unknown>;
}
function text(value: unknown, min: number, max: number) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) throw new Error("متن یا شناسه نامعتبر است");
  return value.trim();
}
export function parseExceptionalRequest(value: unknown) {
  const body = object(value);
  if (Object.keys(body).sort().join(",") !== "assignmentIds,end,mandatory,reason,start,title,workDate" || typeof body.mandatory !== "boolean" || !Array.isArray(body.assignmentIds) || !body.assignmentIds.length || body.assignmentIds.length > 100) throw new Error("درخواست شیفت نامعتبر است");
  const ids = body.assignmentIds.map(v => text(v,1,128));
  if (ids.some(id => !/^[a-zA-Z0-9_-]+$/.test(id)) || new Set(ids).size !== ids.length) throw new Error("پرسنل نامعتبر یا تکراری است");
  const workDate = text(body.workDate,10,10);
  const interval = buildTehranShiftInterval(workDate,text(body.start,5,5),text(body.end,5,5));
  // First release covers one civil date; overnight exceptions need cross-date conflict and leave integration.
  if (interval.crossesMidnight) throw new Error("شیفت استثنایی عبوری از نیمه‌شب هنوز پشتیبانی نمی‌شود");
  return { assignmentIds: ids, workDate:new Date(workDate+"T00:00:00Z"), startsAt:new Date(interval.startsAt), endsAt:new Date(interval.endsAt), mandatory:body.mandatory, title:text(body.title,2,150),reason:text(body.reason,5,1000) };
}
export function parseExceptionalReview(value: unknown) {
  const body = object(value);
  if (Object.keys(body).sort().join(",") !== "action,id,reason,version" || (body.action !== "APPROVE" && body.action !== "REJECT") || body.version !== 1) throw new Error("تصمیم نامعتبر است");
  const id = text(body.id,1,128);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("شناسه نامعتبر است");
  return { id, action:body.action, version:1, reason:text(body.reason,5,1000) };
}

/** Change of an already approved plan; employee and date are immutable. */
export function parseExceptionalChange(value: unknown) {
  const body = object(value);
  const action = body.action;
  if (body.version !== 2 || (action !== "CANCEL" && action !== "AMEND")) throw new Error("تصمیم نامعتبر است");
  const keys = Object.keys(body).sort().join(",");
  if (keys !== (action === "CANCEL" ? "action,id,reason,version" : "action,end,id,mandatory,reason,start,title,version")) throw new Error("درخواست تغییر نامعتبر است");
  const id = text(body.id,1,128);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("شناسه نامعتبر است");
  const reason = text(body.reason,5,1000);
  if (action === "CANCEL") return { id, version:2, action, reason } as const;
  if (typeof body.mandatory !== "boolean") throw new Error("الزام حضور نامعتبر است");
  const start = text(body.start,5,5), end = text(body.end,5,5);
  const interval = buildTehranShiftInterval("2099-01-01",start,end);
  if (interval.crossesMidnight) throw new Error("شیفت استثنایی شبانه هنوز پشتیبانی نمی‌شود");
  return { id, version:2, action, reason, start, end, title:text(body.title,2,150), mandatory:body.mandatory } as const;
}
