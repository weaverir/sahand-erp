/** Refund only the unused part of the immutable charged schedule. No live shift lookup. */
export function calculateEarlyReturn(input: {
  startAt: Date; endAt: Date; returnedAt: Date; approvedMinutes: number; schedule: unknown;
}): { usedMinutes: number; refundedMinutes: number } | null {
  const { startAt, endAt, returnedAt, approvedMinutes, schedule } = input;
  const start = startAt.getTime(), end = endAt.getTime(), returned = returnedAt.getTime();
  if (![start, end, returned].every(Number.isFinite) || start >= end || returned < start || returned >= end ||
      !Number.isSafeInteger(approvedMinutes) || approvedMinutes <= 0 || !schedule || typeof schedule !== 'object' || Array.isArray(schedule)) return null;
  const raw = schedule as Record<string, unknown>;
  if (raw.version !== 1 || raw.minutes !== approvedMinutes || !Array.isArray(raw.intervals) || !raw.intervals.length || raw.intervals.length > 1000) return null;
  let previous = start, totalMs = 0, usedMs = 0;
  for (const item of raw.intervals) {
    if (!item || typeof item !== 'object' || typeof item.startAt !== 'string' || typeof item.endAt !== 'string') return null;
    const a = Date.parse(item.startAt), b = Date.parse(item.endAt);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < previous || a >= b || b > end) return null;
    previous = b;
    totalMs += b - a;
    usedMs += Math.max(0, Math.min(b, returned) - a);
  }
  if (totalMs !== approvedMinutes * 60000) return null;
  // A partially consumed minute is not credited back as a whole minute.
  const usedMinutes = Math.ceil(usedMs / 60000);
  return { usedMinutes, refundedMinutes: approvedMinutes - usedMinutes };
}
