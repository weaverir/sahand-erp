import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { applyApprovedCorrections, type CorrectionRequest } from "@/modules/attendance/attendance-correction-policy";
import { allocationPresence, allocationDayKind, allocateWork } from "@/modules/attendance/work-allocation-policy";
import { assertAttendanceIntervalWritable } from "@/modules/attendance/monthly-period-write-guard";
import { ClosedMonthlyPeriodError } from "@/modules/attendance/monthly-period-lock-policy";
import { getTehranWorkDateBounds } from "@/modules/attendance/tehran-work-date-bounds";
import { evaluateHrAttendanceEditWindow } from "@/modules/attendance/attendance-hr-edit-window";

const headers = { "Cache-Control": "no-store, private" };
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status, headers });
class AllocationError extends Error { constructor(message: string, readonly status = 409) { super(message); } }
type Context = { params: Promise<{ id: string }> };
async function requireHr(tx: Prisma.TransactionClient, userId: string, assignmentId: string | null | undefined) {
  const now = new Date();
  const user = await tx.user.findUnique({ where: { id: userId }, select: {
    isActive: true, isSystem: true,
    roles: { where: { isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], role: { isActive: true } }, select: { role: { select: { key: true } } } },
    employeeAssignments: { where: { id: assignmentId ?? "", status: "ACTIVE", startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] },
      select: { roles: { where: { isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], role: { isActive: true } }, select: { role: { select: { key: true } } } } } },
  } });
  const keys = [...(user?.roles ?? []), ...(user?.employeeAssignments.flatMap(a => a.roles) ?? [])].map(r => r.role.key);
  if (!user?.isActive || user.isSystem || keys.includes("system_admin") || !keys.includes("hr_manager")) throw new AllocationError("فقط مدیر منابع انسانی مجاز است.", 403);
}
async function evidence(tx: Prisma.TransactionClient, id: string, userId: string) {
  const record = await tx.attendanceRecord.findUnique({ where: { id }, include: {
    employeeAssignment: { select: { userId: true } }, events: { orderBy: [{ occurredAt: "asc" }, { id: "asc" }] }, adjustments: true,
  } });
  if (!record) throw new AllocationError("رکورد یافت نشد.", 404);
  if (record.employeeAssignment.userId === userId) throw new AllocationError("تأیید کارکرد شخصی مجاز نیست.", 403);
  if (record.requiredMinutes !== 0 || !["COMPLETED", "PENDING_REVIEW"].includes(record.status) || record.approvedAt || record.approvedByUserId || record.workAllocation !== null) throw new AllocationError("این رکورد آماده تعیین تکلیف حضور بدون شیفت نیست.");
  if (record.adjustments.some(a => a.status === "PENDING")) throw new AllocationError("ابتدا اصلاحات باز را تعیین تکلیف کنید.");
  const adjustments: CorrectionRequest[] = record.adjustments.map(a => ({ ...a, status: a.status === "CANCELLED" ? "REJECTED" : a.status }));
  let presence: ReturnType<typeof allocationPresence>;
  try {
    const effective = applyApprovedCorrections({ events: record.events, adjustments });
    presence = allocationPresence(effective.map(e => ({ type: e.eventType, occurredAt: e.occurredAt })));
  } catch (e) { throw new AllocationError(e instanceof Error ? e.message : "تردد نامعتبر است."); }
  const dates = presence.map(d => new Date(`${d.date}T00:00:00.000Z`));
  const holidays = await tx.holidayCalendarDay.findMany({ where: { date: { in: dates }, calendar: { isActive: true } }, select: { date: true, isHoliday: true, isWorkingDayOverride: true } });
  const weekStarts = dates.map(d => new Date(d.getTime() - ((d.getUTCDay() + 1) % 7) * 86400000));
  const weeks = await tx.employeeShiftSchedule.findMany({ where: { employeeUserId: record.employeeAssignment.userId, status: "APPROVED", weekStartDate: { in: weekStarts } }, select: { weekStartDate: true, segments: { select: { workDate: true, requiredMinutes: true } } } });
  const days = presence.map((d, index) => {
    const matches = holidays.filter(h => h.date.toISOString().slice(0, 10) === d.date);
    if (matches.length > 1) throw new AllocationError("برای یک تاریخ چند تقویم فعال وجود دارد.");
    const approved = weeks.filter(w => w.weekStartDate.getTime() === weekStarts[index].getTime());
    if (approved.length > 1) throw new AllocationError("چند برنامه هفتگی مصوب برای یک هفته وجود دارد.");
    const rest = approved.length === 1 && !approved[0].segments.some(seg => seg.workDate.toISOString().slice(0, 10) === d.date && seg.requiredMinutes > 0);
    // Explicit legacy off day or calendar rest; an absent shift is not itself a rest day.
    return { ...d, dayKind: allocationDayKind(d.date, matches[0]?.isHoliday ?? false,
      rest || matches[0]?.isWorkingDayOverride === false || (record.shiftAssignmentId !== null && d.date === record.workDate.toISOString().slice(0, 10))) };
  });
  const evidenceKey = createHash("sha256").update(JSON.stringify([record.updatedAt.toISOString(), days, record.events.map(e => [e.id, e.eventType, e.occurredAt.toISOString()]), record.adjustments.map(a => [a.id, a.status, a.updatedAt.toISOString()]).sort()])).digest("hex");
  return { record, days, evidenceKey };
}
function handle(e: unknown) {
  if (e instanceof AllocationError) return error(e.message, e.status);
  if (e instanceof ClosedMonthlyPeriodError) return error(e.message, 409);
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034") return error("رکورد هم‌زمان تغییر کرده است؛ تازه‌سازی کنید.", 409);
  console.error("attendance work allocation", e);
  return error("تعیین تکلیف کارکرد انجام نشد.", 500);
}
export async function GET(request: NextRequest, context: Context) {
  let auth;
  try { auth = await authorizeGlobalRequest(request, "attendance.attendance.update"); } catch { return error("مجوز کافی ندارید.", 403); }
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return error("شناسه نامعتبر است.", 400);
  try {
    const result = await prisma.$transaction(async tx => {
      await requireHr(tx, auth.user.id, auth.assignmentId);
      const { record, days, evidenceKey } = await evidence(tx, id, auth.user.id);
      return { id, updatedAt: record.updatedAt.toISOString(), days, evidenceKey };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return NextResponse.json(result, { headers });
  } catch (e) { return handle(e); }
}
export async function POST(request: NextRequest, context: Context) {
  let auth;
  try { assertSameOriginRequest(request); auth = await authorizeGlobalRequest(request, "attendance.attendance.update"); } catch { return error("مجوز کافی ندارید.", 403); }
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return error("شناسه نامعتبر است.", 400);
  let body: unknown;
  try { const raw = await request.text(); if (raw.length > 8192) return error("درخواست بزرگ است.", 413); body = JSON.parse(raw); } catch { return error("درخواست نامعتبر است.", 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).sort().join(",") !== "choices,evidenceKey,reason,updatedAt") return error("درخواست نامعتبر است.", 400);
  const { choices, reason, updatedAt, evidenceKey: expectedEvidence } = body as Record<string, unknown>;
  if (typeof expectedEvidence !== "string" || !/^[a-f0-9]{64}$/.test(expectedEvidence) || typeof updatedAt !== "string" || typeof reason !== "string" || reason.trim().length < 5 || reason.length > 2000) return error("نسخه رکورد و دلیل تصمیم الزامی است.", 400);
  try {
    const result = await prisma.$transaction(async tx => {
      await requireHr(tx, auth.user.id, auth.assignmentId);
      await tx.$queryRaw`SELECT id FROM "AttendanceRecord" WHERE id = ${id} FOR UPDATE`;
      const { record, days, evidenceKey } = await evidence(tx, id, auth.user.id);
      if (record.updatedAt.toISOString() !== updatedAt || evidenceKey !== expectedEvidence) throw new AllocationError("رکورد تغییر کرده است؛ تازه‌سازی کنید.");
      // Lock each affected calendar day and origin day, including cross-month attendance.
      const dates = [...new Set([record.workDate.toISOString().slice(0, 10), ...days.map(d => d.date)])].sort();
      for (const date of dates) {
        const workDate = new Date(`${date}T00:00:00.000Z`);
        const bounds = getTehranWorkDateBounds(workDate);
        await assertAttendanceIntervalWritable(tx, bounds.startsAt, bounds.endsAt);
        if (!evaluateHrAttendanceEditWindow({ workDate }).allowed) throw new AllocationError("مهلت اصلاح کارکرد پایان یافته است.");
      }
      let allocated;
      try { allocated = allocateWork(days, choices); } catch (e) { throw new AllocationError(e instanceof Error ? e.message : "ساعات نامعتبر است.", 400); }
      const now = new Date();
      const allocation = { schemaVersion: 1, evidenceKey, days: allocated, reason: reason.trim(), approvedByUserId: auth.user.id, approvedAt: now.toISOString() };
      const updated = await tx.attendanceRecord.updateMany({ where: { id, updatedAt: record.updatedAt, approvedAt: null, approvedByUserId: null }, data: {
        workAllocation: allocation, status: "APPROVED", approvedAt: now, approvedByUserId: auth.user.id,
      } });
      if (updated.count !== 1) throw new AllocationError("رکورد هم‌زمان تغییر کرده است.");
      await tx.auditLog.create({ data: { actorUserId: auth.user.id, action: "ATTENDANCE_WORK_ALLOCATED", entityType: "AttendanceRecord", entityId: id, details: allocation } });
      return allocation;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
    return NextResponse.json({ allocation: result }, { headers });
  } catch (e) { return handle(e); }
}
