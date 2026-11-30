import { identifier, limitedText, plainObject, parseQuantity, printQuantity, unit } from "./execution-policy.ts";

export const TARGET_VIEW = "production.performance.target.view";
export const TARGET_MANAGE = "production.performance.target.manage";
export class DailyTargetError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) { super(message); this.name = "DailyTargetError"; this.statusCode = statusCode; }
}
export const workDay = (now: Date) => new Date(+now + 210 * 60000).toISOString().slice(0, 10);
export function parseTargetDay(params: URLSearchParams, now = new Date()) {
  if ([...params.keys()].some(k => k !== "day") || params.getAll("day").length > 1) throw new DailyTargetError("فیلتر تاریخ نامعتبر است.", 400);
  const value = params.get("day") ?? workDay(now), day = new Date(value + "T00:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== value || value < "2023-03-21" || value > workDay(new Date(+now + 90 * 86400000))) throw new DailyTargetError("تاریخ معتبر تا ۹۰ روز آینده لازم است.", 400);
  return day;
}
export function parseTargetCommand(raw: unknown) {
  try {
    const v = plainObject(raw, ["assignmentId", "expectedRevision", "quantity", "note"]);
    const revision = v.expectedRevision;
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision >= 1000) throw new Error("نسخه هدف نامعتبر است.");
    return { assignmentId: identifier(v.assignmentId), expectedRevision: revision,
      quantity: printQuantity(parseQuantity(v.quantity, "METER")), note: limitedText(v.note, 500, true) };
  } catch (e) { throw new DailyTargetError(e instanceof Error ? e.message : "درخواست نامعتبر است.", 400); }
}
export function targetQuantity(quantity: string, outputUnit: unknown) {
  try { return printQuantity(parseQuantity(quantity, unit(outputUnit))); }
  catch (e) { throw new DailyTargetError(e instanceof Error ? e.message : "واحد یا مقدار هدف نامعتبر است.", 400); }
}
type Window = { startsAt: Date; endsAt: Date };
type Segment = Window & { id: string; scheduleId: string; requiredMinutes: number };
// The planned baseline excludes unpaid gaps; it is not a claim of actual attendance.
export function plannedTargetBasis(session: Window, segments: readonly Segment[]) {
  const start = +session.startsAt, end = +session.endsAt;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 16 * 3600000 || !segments.length || segments.length > 100) throw new DailyTargetError("بازه مصوب شیفت معتبر نیست.");
  if (new Set(segments.map(s=>s.id)).size !== segments.length || segments.some(s => !s.id || !s.scheduleId || !Number.isFinite(+s.startsAt) || !Number.isFinite(+s.endsAt) || +s.endsAt <= +s.startsAt || !Number.isSafeInteger(s.requiredMinutes) || s.requiredMinutes < 0 || s.requiredMinutes > (+s.endsAt - +s.startsAt)/60000)) throw new DailyTargetError("شواهد برنامه منابع انسانی نامعتبر است.");
  const clipped = segments.map(s => ({source:s,start: Math.max(start, +s.startsAt), end: Math.min(end, +s.endsAt)})).filter(s => s.end > s.start).sort((a,b) => a.start - b.start);
  if (!clipped.length || clipped[0].start !== start || clipped[clipped.length - 1].end !== end || clipped.some((s,i) => i > 0 && s.start < clipped[i-1].end)) throw new DailyTargetError("پوشش برنامه مصوب منابع انسانی ناقص یا هم‌پوشان است.");
  const slices = clipped.map(({source,start,end})=>{
    const entire = start === +source.startsAt && end === +source.endsAt;
    const fullMinutes = (+source.endsAt - +source.startsAt)/60000;
    // A partial window cannot allocate unspecified internal breaks safely.
    if (!entire && source.requiredMinutes !== fullMinutes) throw new DailyTargetError("بازه جزئی شیفت با دقایق موظفی کمتر از طول بازه؛ محل استراحت مشخص نیست.");
    return {id:source.id,scheduleId:source.scheduleId,sourceStartsAt:source.startsAt.toISOString(),sourceEndsAt:source.endsAt.toISOString(),requiredMinutes:source.requiredMinutes,startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString(),plannedMinutes:entire?source.requiredMinutes:(end-start)/60000};
  });
  if(slices.some(s=>!Number.isSafeInteger(s.plannedMinutes))) throw new DailyTargetError("دقایق جزئی نامعتبر است.");
  const minutes = slices.reduce((sum,s)=>sum+s.plannedMinutes,0);
  if (!Number.isSafeInteger(minutes) || minutes <= 0 || minutes > 960) throw new DailyTargetError("دقایق مبنای هدف معتبر نیست.");
  return { minutes, segments: slices };
}

/** Adapt only validated mandatory exceptional coverage to the immutable target evidence format. */
export function exceptionalTargetSegments(holiday: { exceptionalShiftId: string | null; segments: readonly Window[] }): Segment[] {
  if (!holiday.exceptionalShiftId || holiday.segments.length !== 1) return [];
  const span = holiday.segments[0];
  return [{ ...span, id: holiday.exceptionalShiftId, scheduleId: `exceptional:${holiday.exceptionalShiftId}`, requiredMinutes: (+span.endsAt - +span.startsAt) / 60000 }];
}
