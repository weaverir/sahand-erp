import { uniquePresenceMinutes, type WorkInterval } from "./holiday-work-policy";

/** Separate holiday presence into scheduled holiday work and holiday overtime.
 * Friday and official holidays share this policy. Inputs must already be split
 * by the Tehran calendar date and de-duplicated across attendance records.
 */
export function calculateHolidayOvertime(input: {
  attendance: WorkInterval[];
  scheduled: WorkInterval[];
}): { holidayWorkMinutes: number; holidayOvertimeMinutes: number } {
  const actualMinutes = uniquePresenceMinutes(input.attendance);
  const scheduledMinutes = uniquePresenceMinutes(input.scheduled);
  return {
    holidayWorkMinutes: Math.min(actualMinutes, scheduledMinutes),
    holidayOvertimeMinutes: Math.max(0, actualMinutes - scheduledMinutes),
  };
}
