export class OversightQueryError extends Error {
  readonly statusCode = 400;
}
export class OversightCapacityError extends Error {
  readonly statusCode = 422;
}
export const LETTER_LIMIT = 5000;
export const REFERRAL_LIMIT = 20000;
const DAY = 86400000;
const HOUR = 3600000;
const invalid = () => new OversightQueryError("فیلتر گزارش نامعتبر است یا بازه بیش از ۳۶۶ روز است.");
export type OversightFilter = { from: string; to: string; q: string; status: string; unit: string; employee: string; overdue: boolean; page: number };
function calendarDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "2023-01-01" || value > "2100-12-31") throw invalid();
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw invalid();
  return date;
}
export function parseOversightQuery(params: URLSearchParams, now: Date) {
  const keys = ["from", "to", "q", "status", "unit", "employee", "overdue", "page"];
  for (const key of params.keys()) if (!keys.includes(key) || params.getAll(key).length !== 1) throw invalid();
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Tehran" }).formatToParts(now);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const to = params.get("to") ?? today;
  const from = params.get("from") ?? new Date(calendarDate(to).getTime() - 29 * DAY).toISOString().slice(0, 10);
  const first = calendarDate(from), last = calendarDate(to);
  if (last < first || (last.getTime() - first.getTime()) / DAY >= 366 || to > today) throw invalid();
  const q = (params.get("q") ?? "").trim(), unit = params.get("unit") ?? "", employee = params.get("employee") ?? "", status = params.get("status") ?? "";
  const overdue = params.get("overdue") ?? "0", rawPage = params.get("page") ?? "1", page = Number(rawPage);
  if (q.length > 200 || unit.length > 200 || /[\u0000-\u001f]/.test(q + unit) || (employee && !/^[A-Za-z0-9_-]{1,128}$/.test(employee)) || !["", "PENDING", "CLOSED", "REJECTED"].includes(status) || !["0", "1"].includes(overdue) || !/^[1-9]\d*$/.test(rawPage) || !Number.isSafeInteger(page) || page > Math.ceil(LETTER_LIMIT / 30)) throw invalid();
  const filter: OversightFilter = { from, to, q, unit, employee, status, overdue: overdue === "1", page };
  // Tehran civil-day boundaries for the current fixed +03:30 regime.
  const start = new Date(`${from}T00:00:00+03:30`);
  const end = new Date(new Date(`${to}T00:00:00+03:30`).getTime() + DAY);
  return { filter, start, end };
}
export type AnalyticsLetter = { id: string; subject: string; status: string; priority: string; createdAt: Date; currentReviewerAssignmentId: string | null; revisionPending?: boolean };
export type AnalyticsReferral = { id: string; letterId: string; targetUserId: string; targetName: string; targetUnit: string; status: string; createdAt: Date; dueAt: Date | null; repliedAt: Date | null };
export type Reviewer = { id: string; user: { fullName: string }; organizationUnit: { name: string } };
type Metrics = { required: number; pending: number; answered: number; informational: number; rejected: number; cancelled: number; overdue: number; dueSoon: number; timedReplies: number; averageHours: number | null; onTime: number; late: number; deadlineReplies: number };
function stats(rows: readonly AnalyticsReferral[], now: Date): Metrics {
  let pending = 0, answered = 0, informational = 0, rejected = 0, cancelled = 0, overdue = 0, dueSoon = 0, timedReplies = 0, elapsed = 0, onTime = 0, late = 0;
  for (const r of rows) {
    if (r.status === "INFORMATIONAL") { informational++; continue; }
    if (r.status === "PENDING") {
      pending++;
      if (r.dueAt) { const remaining = r.dueAt.getTime() - now.getTime(); if (remaining <= 0) overdue++; else if (remaining <= 24 * HOUR) dueSoon++; }
    }
    if (r.status === "CANCELLED") { cancelled++; continue; }
    if (r.status === "REPLIED" || r.status === "REJECTED") {
      if(r.status === "REJECTED") rejected++;
      answered++;
      if (r.repliedAt && r.repliedAt >= r.createdAt && r.repliedAt <= now) {
        timedReplies++; elapsed += r.repliedAt.getTime() - r.createdAt.getTime();
        if (r.dueAt) { if (r.repliedAt <= r.dueAt) onTime++; else late++; }
      }
    }
  }
  return { required: pending + answered, pending, answered, informational, rejected, cancelled, overdue, dueSoon, timedReplies, averageHours: timedReplies ? elapsed / HOUR / timedReplies : null, onTime, late, deadlineReplies: onTime + late };
}
function grouped<T extends object>(rows: readonly AnalyticsReferral[], key: (r: AnalyticsReferral) => string, describe: (r: AnalyticsReferral) => T, now: Date) {
  const groups = new Map<string, { label: T; rows: AnalyticsReferral[] }>();
  for (const r of rows) { const k = key(r); const g = groups.get(k); if (g) g.rows.push(r); else groups.set(k, { label: describe(r), rows: [r] }); }
  return [...groups].map(([id, g]) => ({ id, ...g.label, ...stats(g.rows, now) })).sort((a,b) => b.overdue - a.overdue || b.pending - a.pending || a.id.localeCompare(b.id));
}
export function buildOversightReport(letters: readonly AnalyticsLetter[], referrals: readonly AnalyticsReferral[], reviewers: readonly Reviewer[], filter: OversightFilter, now: Date) {
  if (letters.length > LETTER_LIMIT || referrals.length > REFERRAL_LIMIT) throw new OversightCapacityError("حجم گزارش بیش از حد مجاز است؛ بازه تاریخ را کوتاه‌تر کنید.");
  const letterIds = new Set(letters.map(l => l.id));
  if (letterIds.size !== letters.length || new Set(referrals.map(r => r.id)).size !== referrals.length || referrals.some(r => !letterIds.has(r.letterId) || !["PENDING", "REPLIED", "INFORMATIONAL", "REJECTED", "CANCELLED"].includes(r.status)) || letters.some(l => !["PENDING", "CLOSED", "REJECTED"].includes(l.status))) throw new Error("Invalid correspondence snapshot");
  const units = [...new Set(referrals.map(r => r.targetUnit))].sort((a,b) => a.localeCompare(b,"fa"));
  const employees = [...new Map(referrals.map(r => [r.targetUserId, r.targetName])).entries()].map(([id,name]) => ({id,name})).sort((a,b) => a.name.localeCompare(b.name,"fa"));
  const matching = referrals.filter(r => (!filter.unit || r.targetUnit === filter.unit) && (!filter.employee || r.targetUserId === filter.employee));
  const byLetter = new Map<string, AnalyticsReferral[]>();
  for (const r of matching) { const list = byLetter.get(r.letterId); if (list) list.push(r); else byLetter.set(r.letterId,[r]); }
  const normalize = (s: string) => s.replace(/ي/g,"ی").replace(/ك/g,"ک").toLocaleLowerCase("fa");
  const visible = letters.filter(l => (!filter.q || normalize(l.subject).includes(normalize(filter.q))) && (!filter.status || l.status === filter.status) && (!(filter.unit || filter.employee) || byLetter.has(l.id)) && (!filter.overdue || (byLetter.get(l.id) ?? []).some(r => r.status === "PENDING" && r.dueAt && r.dueAt <= now)));
  const visibleIds = new Set(visible.map(l => l.id));
  const selected = matching.filter(r => visibleIds.has(r.letterId));
  const counts = { pending: visible.filter(l => l.status === "PENDING").length, closed: visible.filter(l => l.status === "CLOSED").length, rejected: visible.filter(l => l.status === "REJECTED").length };
  const reviewerMap = new Map(reviewers.map(r => [r.id,r]));
  const stops = new Map<string, { id: string; name: string; unit: string; count: number }>();
  for (const l of visible) if (l.status === "PENDING" && !l.revisionPending) {
    const id = l.currentReviewerAssignmentId ?? ""; const person = reviewerMap.get(id);
    const key = id || "unassigned";
    const prior = stops.get(key);
    stops.set(key,{ id:key, name: person?.user.fullName ?? "مسئول نامشخص", unit:person?.organizationUnit.name ?? "واحد نامشخص", count:(prior?.count ?? 0)+1 });
  }
  return { filter, asOf: now.toISOString(), total: visible.length, counts, metrics:stats(selected,now), units, employees, unitStats:grouped(selected,r=>r.targetUnit,r=>({name:r.targetUnit}),now), employeeStats:grouped(selected,r=>r.targetUserId,r=>({name:r.targetName}),now), reviewerStops:[...stops.values()].sort((a,b)=>b.count-a.count || a.id.localeCompare(b.id)), letters:visible.slice((filter.page-1)*30,filter.page*30).map(l=>({ ...l, reviewer:reviewerMap.get(l.currentReviewerAssignmentId??"") ?? null, pending: (byLetter.get(l.id)??[]).filter(r=>r.status==="PENDING").length, overdue: (byLetter.get(l.id)??[]).filter(r=>r.status==="PENDING" && r.dueAt && r.dueAt<=now).length })) };
}
export type OversightReport = ReturnType<typeof buildOversightReport>;
