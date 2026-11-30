import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authenticateRequest, RequestOriginError } from "@/modules/auth/auth.middleware";
import { validateCorrectionRequest, type CorrectionEventType } from "@/modules/attendance/attendance-correction-policy";
import { assertAttendanceIntervalWritable } from "@/modules/attendance/monthly-period-write-guard";
import { ClosedMonthlyPeriodError } from "@/modules/attendance/monthly-period-lock-policy";
import { correctionPeriodImpact } from "@/modules/attendance/correction-period-impact";
import { AuthError } from "@/modules/auth/auth.service";

class SubmissionFailure extends Error {
  constructor(message: string, readonly statusCode: number, readonly code?: string) { super(message); }
}

const eventTypes = new Set(["CHECK_IN", "CHECK_OUT", "BREAK_START", "BREAK_END", "AUTO_CHECK_OUT"]);
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function optionalDate(value: unknown): Date | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : undefined;
}

/** Employee reports an attendance problem; no direct modification of raw events. */
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const actor = await authenticateRequest(request);
    if (Number(request.headers.get("content-length") ?? 0) > 12_000) {
      return NextResponse.json({ error: "حجم درخواست زیاد است." }, { status: 413 });
    }
    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: "JSON نامعتبر است." }, { status: 400 });
    }
    if (!isObject(body) || typeof body.recordId !== "string" || body.recordId.length > 128 ||
        !body.recordId.trim() || typeof body.reason !== "string" ||
        (body.attendanceEventId != null && (typeof body.attendanceEventId !== "string" || body.attendanceEventId.length > 128)) ||
        (body.proposedEventType != null && (typeof body.proposedEventType !== "string" || !eventTypes.has(body.proposedEventType)))) {
      return NextResponse.json({ error: "اطلاعات درخواست معتبر نیست." }, { status: 400 });
    }
    const recordId = body.recordId as string;
    const reason = body.reason as string;
    const proposedOccurredAt = optionalDate(body.proposedOccurredAt);
    if (proposedOccurredAt === undefined) {
      return NextResponse.json({ error: "زمان پیشنهادی نامعتبر است." }, { status: 400 });
    }
    const attendanceEventId = (body.attendanceEventId as string | null | undefined) ?? null;
    const proposedEventType = (body.proposedEventType as CorrectionEventType | null | undefined) ?? null;
    const result = await prisma.$transaction(async (tx) => {
      // Same lock order as HR review and verified attendance: employee, record, periods.
      const users = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "User" WHERE id = ${actor.id} AND "isActive" = true FOR UPDATE`;
      if (users.length !== 1) throw new SubmissionFailure("حساب کاربری فعال نیست.", 403);
      const reference = await tx.attendanceRecord.findFirst({
        where: { id: recordId, employeeAssignment: { userId: actor.id } }, select: { id: true },
      });
      if (!reference) throw new SubmissionFailure("رکورد پیدا نشد.", 404);
      await tx.$queryRaw`SELECT id FROM "AttendanceRecord" WHERE id = ${reference.id} FOR UPDATE`;
      const record = await tx.attendanceRecord.findFirst({
        where: { id: reference.id, employeeAssignment: { userId: actor.id } },
        select: {
          id: true, workDate: true, firstCheckInAt: true, lastCheckOutAt: true,
          scheduledStartAt: true, scheduledEndAt: true,
          employeeAssignment: { select: { userId: true } },
          events: { select: { id: true, eventType: true, occurredAt: true } },
          adjustments: { select: { status: true, attendanceEventId: true, proposedOccurredAt: true } },
        },
      });
      if (!record || record.employeeAssignment.userId !== actor.id) throw new SubmissionFailure("رکورد پیدا نشد.", 404);
      const decision = validateCorrectionRequest({
        actor: "EMPLOYEE", requesterUserId: actor.id, recordOwnerUserId: record.employeeAssignment.userId,
        recordId: record.id, attendanceEventId, proposedEventType, proposedOccurredAt,
        reason, events: record.events,
        existingRequests: record.adjustments.map(item => ({
          attendanceEventId: item.attendanceEventId,
          status: item.status === "PENDING" ? "PENDING" as const : "REJECTED" as const,
        })),
      });
      if (!decision.allowed) throw new SubmissionFailure(decision.message, decision.code === "DUPLICATE_PENDING" ? 409 : 400, decision.code);
      // Proposal must be writable too, but is not effective attendance until approval.
      const basis = {
        workDate: record.workDate, rawEventTimes: record.events.map(e => e.occurredAt),
        approvedCorrectionTimes: record.adjustments.filter(a => a.status === "APPROVED").map(a => a.proposedOccurredAt),
        proposedTime: proposedOccurredAt,
        firstCheckInAt: record.firstCheckInAt, lastCheckOutAt: record.lastCheckOutAt,
        scheduledStartAt: record.scheduledStartAt, scheduledEndAt: record.scheduledEndAt,
      };
      let proposed: ReturnType<typeof correctionPeriodImpact>;
      let current: ReturnType<typeof correctionPeriodImpact>;
      try {
        proposed = correctionPeriodImpact({ ...basis, decision: "APPROVED" });
        current = correctionPeriodImpact({ ...basis, decision: "REJECTED" });
      } catch { throw new SubmissionFailure("بازه زمانی اصلاح معتبر نیست.", 409); }
      await assertAttendanceIntervalWritable(tx, proposed.lock.startsAt, proposed.lock.endsAt);
      const created = await tx.attendanceAdjustment.create({
        data: {
          attendanceRecordId: record.id, attendanceEventId,
          requestedByUserId: actor.id, proposedEventType,
          proposedOccurredAt, reason: reason.trim(), status: "PENDING",
        },
        select: { id: true, status: true, createdAt: true },
      });
      // Pending status changes current review evidence, not the proposed future punch.
      const interval = { startsAt: { lt: current.affected.endsAt }, endsAt: { gt: current.affected.startsAt } };
      await tx.attendanceMonthlyPeriod.updateMany({ where: { ...interval, status: { in: ["OPEN", "REOPENED"] } }, data: { calculatedAt: null, revision: { increment: 1 } } });
      await tx.attendanceMonthlyPeriod.updateMany({ where: { ...interval, status: { in: ["CALCULATING", "PENDING_REVIEW"] } }, data: { status: "REOPENED", calculatedAt: null, revision: { increment: 1 } } });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 });
    return NextResponse.json({ request: result, message: "درخواست برای بررسی منابع انسانی ثبت شد." }, { status: 201 });
  } catch (error) {
    if (error instanceof SubmissionFailure) return NextResponse.json({ error: error.message, code: error.code }, { status: error.statusCode });
    if (error instanceof AuthError || error instanceof RequestOriginError) return NextResponse.json({ error: error.message }, { status: error.statusCode });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "اطلاعات هم‌زمان تغییر کرده است؛ دوباره بررسی کنید." }, { status: 409 });
    }
    if (error instanceof ClosedMonthlyPeriodError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("attendance/me/corrections POST", error);
    return NextResponse.json({ error: "ثبت درخواست انجام نشد." }, { status: 500 });
  }
}
