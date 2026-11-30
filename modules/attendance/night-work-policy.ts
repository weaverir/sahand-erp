/** Pure night-work minutes. Counts unique actual working presence from 22:00
 * through 06:00 in Asia/Tehran, excluding gaps and breaks already removed
 * from the supplied intervals. No payroll or shift-eligibility decision here.
 */
export interface NightInterval { startAt: string; endAt: string }
const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tehran", hour: "2-digit", hourCycle: "h23",
});
export function calculateNightWorkMinutes(intervals: NightInterval[], precise = false): number {
  const ranges = intervals.map(({ startAt, endAt }) => {
    const start = new Date(startAt).getTime();
    const end = new Date(endAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
        (!precise && (start % 60000 !== 0 || end % 60000 !== 0))) {
      throw new Error("Night work intervals must be positive, minute-aligned ISO instants");
    }
    return { start, end };
  }).sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: typeof ranges = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  let milliseconds = 0;
  // Tehran local hour boundaries occur on UTC :00 or :30, including
  // historical clock changes. Each half-hour UTC bucket is homogeneous.
  const bucket = 30 * 60000;
  for (const { start, end } of merged) {
    let t = start;
    while (t < end) {
      const next = Math.min(end, (Math.floor(t / bucket) + 1) * bucket);
      const hour = Number(clock.format(new Date(t)));
      if (hour >= 22 || hour < 6) milliseconds += next - t;
      t = next;
    }
  }
  const minutes = Math.floor(milliseconds / 60000);
  if (!Number.isSafeInteger(minutes)) throw new Error("Invalid night-work total");
  return minutes;
}
