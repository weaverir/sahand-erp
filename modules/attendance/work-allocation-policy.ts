import { calculateAttendance, type AttendancePunch } from "./attendance-calculator";

export type AllocationDayKind = "REGULAR" | "OFFICIAL_HOLIDAY" | "FRIDAY" | "REST_DAY";
export type AllocationDay = { date: string; dayKind: AllocationDayKind; availableMinutes: number };
export type AllocationChoice = { date: string; regularMinutes: number; overtimeMinutes: number };
export type AllocatedDay = AllocationDay & AllocationChoice & { rejectedMinutes: number };
export const ALLOCATION_LABELS: Record<AllocationDayKind, { regular: string; overtime: string }> = {
  REGULAR: { regular: "کارکرد عادی", overtime: "اضافه‌کاری عادی" },
  OFFICIAL_HOLIDAY: { regular: "کارکرد عادی روز تعطیل", overtime: "اضافه‌کاری روز تعطیل" },
  FRIDAY: { regular: "کارکرد عادی جمعه", overtime: "اضافه‌کاری جمعه" },
  REST_DAY: { regular: "کارکرد عادی روز استراحت", overtime: "اضافه‌کاری روز استراحت" },
};

/** Civil calendar classification is independent of HR's allocation choice. Official
 * holidays take precedence over Friday; never convert them to normal work. */
export function allocationDayKind(date: string, isHoliday: boolean, restDay: boolean): AllocationDayKind {
  const day = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) throw new Error("تاریخ نامعتبر است.");
  return isHoliday ? "OFFICIAL_HOLIDAY" : day.getUTCDay() === 5 ? "FRIDAY" : restDay ? "REST_DAY" : "REGULAR";
}

/** Modern Tehran dates (UTC+03:30). Round once per civil day, never add gaps.
 * Seconds crossing midnight remain in their actual day; fractional minute remainder
 * cannot be allocated twice. Complete, clean sessions only. */
export function allocationPresence(punches: AttendancePunch[]): Array<{ date: string; availableMinutes: number }> {
  const calculation = calculateAttendance({ punches, requiredMinutes: 0 });
  if (!calculation.isComplete || calculation.requiresReview) throw new Error("ابتدا ترددهای ناقص یا نامعتبر را اصلاح کنید.");
  const byDate = new Map<string, number>();
  const offset = 210 * 60000, day = 86400000;
  for (const interval of calculation.presenceIntervals) {
    let cursor = Date.parse(interval.startAt);
    const end = Date.parse(interval.endAt);
    if (end - cursor > 2 * day || cursor < Date.UTC(2023, 2, 22)) throw new Error("بازه حضور برای تعیین تکلیف معتبر نیست.");
    while (cursor < end) {
      const localMidnight = Math.floor((cursor + offset) / day) * day;
      const date = new Date(localMidnight).toISOString().slice(0, 10);
      const next = Math.min(end, localMidnight + day - offset);
      byDate.set(date, (byDate.get(date) ?? 0) + next - cursor);
      cursor = next;
    }
  }
  if (byDate.size === 0 || byDate.size > 3) throw new Error("تعداد روزهای حضور نامعتبر است.");
  return [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, ms]) => ({ date, availableMinutes: Math.floor(ms / 60000) }));
}

export function allocateWork(days: AllocationDay[], choices: unknown): AllocatedDay[] {
  if (!Array.isArray(choices) || choices.length !== days.length || days.length < 1 || days.length > 3) throw new Error("برای تمام تاریخ‌های حضور تصمیم ثبت کنید.");
  const map = new Map<string, AllocationChoice>();
  for (const item of choices) {
    if (!item || typeof item !== "object" || Object.keys(item).sort().join(",") !== "date,overtimeMinutes,regularMinutes" ||
        typeof item.date !== "string" || !Number.isSafeInteger(item.regularMinutes) || !Number.isSafeInteger(item.overtimeMinutes) ||
        item.regularMinutes < 0 || item.overtimeMinutes < 0 || map.has(item.date)) throw new Error("مقادیر تعیین تکلیف معتبر نیستند.");
    map.set(item.date, item);
  }
  return days.map(day => {
    const choice = map.get(day.date);
    if (!choice || choice.regularMinutes + choice.overtimeMinutes > day.availableMinutes) throw new Error("مجموع ساعات تأییدشده بیش از حضور معتبر است.");
    return { ...day, regularMinutes: choice.regularMinutes, overtimeMinutes: choice.overtimeMinutes, rejectedMinutes: day.availableMinutes - choice.regularMinutes - choice.overtimeMinutes };
  });
}
