import { CustomerDirectoryError } from "./customer-directory-policy";

export const FOLLOW_UP_VIEW = "sales.customer_followup.view";
export const FOLLOW_UP_UPDATE = "sales.customer_followup.update";
export const FOLLOW_UP_PAGE_SIZE = 25;
export const FOLLOW_UP_STATUSES = ["ALL", "OPEN", "COMPLETED", "CANCELLED"] as const;
export type CustomerFollowUpStatus = Exclude<(typeof FOLLOW_UP_STATUSES)[number], "ALL">;
export type CustomerFollowUpAction = "RESCHEDULE" | "COMPLETE" | "CANCEL";

export const followUpStatusLabels: Record<CustomerFollowUpStatus, string> = {
  OPEN: "در انتظار پیگیری",
  COMPLETED: "تکمیل‌شده",
  CANCELLED: "لغوشده",
};

export const jalaliMonthLabels = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
] as const;

const DAY_MS = 86_400_000;
const fail = (message: string, status = 400): never => {
  throw new CustomerDirectoryError(message, status);
};

function persianParts(date: Date, timeZone = "UTC") {
  const parts = new Intl.DateTimeFormat("en-US-u-ca-persian", {
    year: "numeric", month: "numeric", day: "numeric", timeZone,
  }).formatToParts(date);
  const read = (key: string) => Number(parts.find((part) => part.type === key)?.value ?? 0);
  return { year: read("year"), month: read("month"), day: read("day") };
}

function isoDay(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function getTehranTodayIso(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tehran",
  }).formatToParts(now);
  const read = (key: string) => parts.find((part) => part.type === key)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function currentJalaliMonth(now = new Date()) {
  return persianParts(now, "Asia/Tehran");
}

function jalaliMonthStart(year: number, month: number): Date | null {
  const scanStart = Date.UTC(year + 620, 2, 1);
  for (let offset = 0; offset < 800; offset += 1) {
    const candidate = new Date(scanStart + offset * DAY_MS);
    const parts = persianParts(candidate);
    if (parts.year === year && parts.month === month && parts.day === 1) return candidate;
  }
  return null;
}

export function jalaliMonthRange(year: number, month: number) {
  if (!Number.isInteger(year) || year < 1402 || year > 1500 || !Number.isInteger(month) || month < 1 || month > 12) {
    return fail("ماه انتخاب‌شده معتبر نیست.");
  }
  const start = jalaliMonthStart(year, month);
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const end = jalaliMonthStart(next.year, next.month);
  if (!start || !end || end <= start) return fail("بازه ماه شمسی قابل محاسبه نیست.");
  const length = Math.round((end.getTime() - start.getTime()) / DAY_MS);
  const days = Array.from({ length }, (_, index) => {
    const date = new Date(start.getTime() + index * DAY_MS);
    return { day: index + 1, iso: isoDay(date) };
  });
  return {
    year,
    month,
    label: jalaliMonthLabels[month - 1],
    start,
    end,
    startWeekday: (start.getUTCDay() + 1) % 7,
    days,
  };
}

export function shiftJalaliMonth(year: number, month: number, delta: number) {
  if (!Number.isInteger(delta) || Math.abs(delta) > 24) return fail("جابجایی ماه نامعتبر است.");
  const total = year * 12 + month - 1 + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  if (nextYear < 1402 || nextYear > 1500) return fail("بازه تقویم خارج از محدوده مجاز است.");
  return { year: nextYear, month: nextMonth };
}

export type CustomerFollowUpQuery = {
  year: number;
  month: number;
  day?: string;
  status: (typeof FOLLOW_UP_STATUSES)[number];
  page: number;
};

export function parseFollowUpQuery(
  raw: Record<string, string | string[] | undefined>,
  now = new Date(),
): CustomerFollowUpQuery {
  if (Object.keys(raw).some((key) => !["jy", "jm", "day", "status", "page"].includes(key))) {
    return fail("فیلتر کارتابل پیگیری نامعتبر است.");
  }
  const current = currentJalaliMonth(now);
  const yearRaw = raw.jy ?? String(current.year);
  const monthRaw = raw.jm ?? String(current.month);
  const status = raw.status ?? "ALL";
  const pageRaw = raw.page ?? "1";
  if (typeof yearRaw !== "string" || !/^14\d{2}$|^1500$/.test(yearRaw)) return fail("سال شمسی نامعتبر است.");
  if (typeof monthRaw !== "string" || !/^(?:[1-9]|1[0-2])$/.test(monthRaw)) return fail("ماه شمسی نامعتبر است.");
  if (typeof status !== "string" || !(FOLLOW_UP_STATUSES as readonly string[]).includes(status)) return fail("وضعیت پیگیری نامعتبر است.");
  if (typeof pageRaw !== "string" || !/^[1-9]\d{0,6}$/.test(pageRaw)) return fail("شماره صفحه نامعتبر است.");
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const range = jalaliMonthRange(year, month);
  const dayRaw = raw.day;
  let day: string | undefined;
  if (dayRaw !== undefined && dayRaw !== "") {
    if (typeof dayRaw !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(dayRaw)) return fail("روز انتخاب‌شده نامعتبر است.");
    const date = new Date(`${dayRaw}T00:00:00.000Z`);
    if (!Number.isFinite(date.getTime()) || isoDay(date) !== dayRaw) return fail("روز انتخاب‌شده نامعتبر است.");
    if (date < range.start || date >= range.end) return fail("روز انتخاب‌شده خارج از ماه جاری است.");
    day = dayRaw;
  }
  return { year, month, ...(day ? { day } : {}), status: status as CustomerFollowUpQuery["status"], page: Number(pageRaw) };
}

export type CustomerFollowUpCommand =
  | { action: "RESCHEDULE"; expectedVersion: number; dueOn: Date; note: string }
  | { action: "COMPLETE"; expectedVersion: number; note: string }
  | { action: "CANCEL"; expectedVersion: number; note: string };

export function parseFollowUpCommand(raw: Record<string, unknown>, now = new Date()): CustomerFollowUpCommand {
  if (Object.keys(raw).some((key) => !["action", "expectedVersion", "dueOn", "note"].includes(key))) return fail("فیلد نامعتبر در عملیات پیگیری.");
  const action = raw.action;
  const versionRaw = raw.expectedVersion;
  if (action !== "RESCHEDULE" && action !== "COMPLETE" && action !== "CANCEL") return fail("اقدام پیگیری نامعتبر است.");
  if (typeof versionRaw !== "string" || !/^\d{1,9}$/.test(versionRaw)) return fail("نسخه پیگیری نامعتبر است.");
  const expectedVersion = Number(versionRaw);
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 || expectedVersion >= 2_147_483_646) return fail("نسخه پیگیری نامعتبر است.");
  const noteRaw = raw.note;
  if (typeof noteRaw !== "string" || noteRaw.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(noteRaw)) return fail("شرح اقدام نامعتبر است.");
  const note = noteRaw.trim();
  if (action === "CANCEL" && !note) return fail("دلیل لغو پیگیری الزامی است.");
  if (action === "RESCHEDULE") {
    if (!note) return fail("دلیل تغییر موعد الزامی است.");
    if (typeof raw.dueOn !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(raw.dueOn)) return fail("تاریخ جدید پیگیری نامعتبر است.");
    const dueOn = new Date(`${raw.dueOn}T00:00:00.000Z`);
    if (!Number.isFinite(dueOn.getTime()) || isoDay(dueOn) !== raw.dueOn || raw.dueOn < getTehranTodayIso(now)) return fail("تاریخ جدید باید امروز یا در آینده باشد.");
    return { action, expectedVersion, dueOn, note };
  }
  return { action, expectedVersion, note: note || (action === "COMPLETE" ? "پیگیری انجام شد." : "پیگیری لغو شد.") };
}

export function followUpTransition(
  current: { status: CustomerFollowUpStatus; version: number; dueOn: Date },
  command: CustomerFollowUpCommand,
  actorId: string,
  now = new Date(),
) {
  if (current.version !== command.expectedVersion) return fail("نسخه پیگیری تغییر کرده است؛ صفحه را تازه‌سازی کنید.", 409);
  if (current.status !== "OPEN") return fail("این پیگیری قبلاً بسته شده است.", 409);
  if (command.action === "RESCHEDULE") {
    if (current.dueOn.getTime() === command.dueOn.getTime()) return fail("موعد جدید با موعد فعلی یکسان است.");
    return { action: command.action, status: "OPEN" as const, dueOn: command.dueOn, completedAt: null, completedById: null, version: current.version + 1, actorId, note: command.note, fromDueOn: current.dueOn };
  }
  if (command.action === "COMPLETE") {
    return { action: command.action, status: "COMPLETED" as const, dueOn: current.dueOn, completedAt: now, completedById: actorId, version: current.version + 1, actorId, note: command.note, fromDueOn: current.dueOn };
  }
  return { action: command.action, status: "CANCELLED" as const, dueOn: current.dueOn, completedAt: null, completedById: null, version: current.version + 1, actorId, note: command.note, fromDueOn: current.dueOn };
}
