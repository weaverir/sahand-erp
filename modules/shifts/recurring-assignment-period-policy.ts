/** Pure date policy for recurring shift assignments. No database access. */
const DAY_MS = 86_400_000;
const TEHRAN_OFFSET_MS = 210 * 60_000;

export type RecurringAssignmentDates = {
  validFrom: Date;
  validTo: Date | null;
};

/**
 * Validity dates are inclusive Tehran civil dates represented at UTC midnight.
 * Include the following civil day because a final-day shift may run overnight.
 * The resulting instant interval is half-open.
 */
export function recurringAssignmentAffectedInterval(dates: RecurringAssignmentDates): {
  startsAt: Date;
  endsAt: Date | null;
} {
  const from = dates.validFrom.getTime();
  const to = dates.validTo?.getTime() ?? null;
  if (!Number.isFinite(from) || (to !== null && (!Number.isFinite(to) || to < from))) {
    throw new Error("Invalid recurring assignment dates");
  }
  return {
    startsAt: new Date(from - TEHRAN_OFFSET_MS),
    endsAt: to === null ? null : new Date(to + 2 * DAY_MS - TEHRAN_OFFSET_MS),
  };
}
