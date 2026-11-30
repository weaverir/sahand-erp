import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";

type Interval = { startsAt: Date; endsAt: Date };

/** Conservative envelope of the origin, persisted times, raw punches and all
 * effective old/new timestamp sources. A point event occupies one millisecond
 * for locking (including an event exactly at midnight). Schedule ends are exclusive.
 * Rejection never applies the proposed time. Keep the existing DB trigger's
 * origin-day neighbour lock separately from actual report invalidation.
 */
export function correctionPeriodImpact(input: {
  workDate: Date;
  rawEventTimes: readonly Date[];
  approvedCorrectionTimes: readonly (Date | null)[];
  proposedTime: Date | null;
  decision: "APPROVED" | "REJECTED";
  firstCheckInAt: Date | null;
  lastCheckOutAt: Date | null;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
}): { affected: Interval; lock: Interval } {
  const origin = getTehranWorkDateBounds(input.workDate);
  let start = origin.startsAt.getTime();
  let end = origin.endsAt.getTime();
  function add(value: Date | null, exclusiveEnd = false) {
    if (value === null) return;
    if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new Error("Invalid correction impact timestamp");
    const ms = value.getTime();
    start = Math.min(start, ms);
    end = Math.max(end, ms + (exclusiveEnd ? 0 : 1));
  }
  for (const time of input.rawEventTimes) add(time);
  for (const time of input.approvedCorrectionTimes) add(time);
  add(input.firstCheckInAt);
  add(input.lastCheckOutAt);
  add(input.scheduledStartAt);
  add(input.scheduledEndAt, true);
  if (input.decision === "APPROVED") add(input.proposedTime);
  const affected = { startsAt: new Date(start), endsAt: new Date(end) };
  const lock = {
    startsAt: new Date(Math.min(start, origin.startsAt.getTime() - 86_400_000)),
    endsAt: new Date(Math.max(end, origin.endsAt.getTime() + 86_400_000)),
  };
  if (![affected.startsAt, affected.endsAt, lock.startsAt, lock.endsAt].every(d => Number.isFinite(d.getTime()))) throw new Error("Invalid correction impact bounds");
  return { affected, lock };
}
