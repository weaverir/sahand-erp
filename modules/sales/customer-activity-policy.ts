import { CustomerDirectoryError } from "./customer-directory-policy";
export const ACTIVITY_VIEW = "sales.customer_activity.view";
export const ACTIVITY_CREATE = "sales.customer_activity.create";
export const ACTIVITY_PAGE_SIZE = 25;
export const activityTypes = { CALL_IN: "تماس ورودی", CALL_OUT: "تماس خروجی", MEETING: "جلسه حضوری", ONLINE_MEETING: "جلسه آنلاین", MESSAGE: "پیام", NEGOTIATION: "مذاکره", OTHER: "سایر" } as const;
export const activityOutcomes = { COMPLETED: "انجام شد", FOLLOW_UP: "نیازمند پیگیری", NO_RESPONSE: "بدون پاسخ", NOT_INTERESTED: "عدم تمایل" } as const;
export const activityFields = ["requestId", "type", "outcome", "subject", "notes", "day", "time", "followUpDay"] as const;
const fail = (message: string): never => { throw new CustomerDirectoryError(message); };
function dayValue(value: string) {
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(value) || value < "2023-01-01") return fail("تاریخ نامعتبر است؛ تاریخ از سال ۲۰۲۳ به بعد مجاز است.");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return fail("تاریخ نامعتبر است.");
  return date;
}
export function parseActivity(raw: Record<string, unknown>, now = new Date()) {
  if (Object.keys(raw).some(key => !activityFields.some(field => field === key))) return fail("فیلد نامعتبر در فرم ارتباط.");
  function read(key: typeof activityFields[number], max: number, required = true) {
    const value = raw[key];
    if (typeof value !== "string" || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) || (required && !value.trim())) return fail("اطلاعات ارتباط ناقص یا نامعتبر است.");
    return value.trim();
  }
  const requestId = read("requestId", 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId)) return fail("شناسه ثبت نامعتبر است.");
  const type = read("type", 30);
  const outcome = read("outcome", 30);
  if (!Object.prototype.hasOwnProperty.call(activityTypes, type) || !Object.prototype.hasOwnProperty.call(activityOutcomes, outcome)) return fail("نوع یا نتیجه ارتباط نامعتبر است.");
  const day = read("day", 10); dayValue(day);
  const time = read("time", 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return fail("ساعت ارتباط نامعتبر است.");
  const occurredAt = new Date(`${day}T${time}:00+03:30`);
  if (occurredAt > now) return fail("زمان ارتباط نمی‌تواند در آینده باشد.");
  const followUpDay = read("followUpDay", 10, false);
  const followUpOn = followUpDay ? dayValue(followUpDay) : null;
  if (followUpDay && followUpDay < day) return fail("تاریخ پیگیری نباید قبل از ارتباط باشد.");
  if (outcome === "FOLLOW_UP" && !followUpOn) return fail("تاریخ پیگیری بعدی را انتخاب کنید.");
  return { requestId, type: type as keyof typeof activityTypes, outcome: outcome as keyof typeof activityOutcomes, subject: read("subject", 160), notes: read("notes", 4000), occurredAt, followUpOn };
}
export function parseActivityPage(raw: Record<string, string | string[] | undefined>) {
  if (Object.keys(raw).some(k => k !== "page")) return fail("پارامتر صفحه نامعتبر است.");
  const page = raw.page ?? "1";
  if (typeof page !== "string" || !/^[1-9]\d{0,6}$/.test(page)) return fail("شماره صفحه نامعتبر است.");
  return Number(page);
}
