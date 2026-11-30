import { uniquePresenceMinutes, type WorkInterval } from "./holiday-work-policy";
import { calculateDailyWork } from "./monthly-work-policy";

/** Classify by actual overlap, not just equal durations. The overtime figure
 * is evidence/proposed overtime, not an HR approval or payroll entitlement.
 * Inputs have already been split by Tehran civil date. */
export function calculateHolidayOvertime(input: {
  attendance: WorkInterval[];
  scheduled: WorkInterval[];
}, precise = false): { holidayWorkMinutes: number; holidayOvertimeMinutes: number } {
  const actualMinutes = uniquePresenceMinutes(input.attendance, precise);
  const overlap = calculateDailyWork({required:input.scheduled,attendance:input.attendance,approvedLeave:[]},precise).workedMinutes;
  return { holidayWorkMinutes: overlap, holidayOvertimeMinutes: actualMinutes-overlap };
}
