import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { assessMonthlyCloseReadiness } from "@/modules/attendance/monthly-close-readiness";

const headers = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Explicitly fail closed until all input write paths and DB concurrency guards have been verified. */
export async function POST(request: NextRequest) {
  try { assertSameOriginRequest(request); } catch { return fail("مبدأ درخواست مجاز نیست.", 403); }
  let actorId: string;
  try {
    const auth = await authorizeGlobalRequest(request, "attendance.attendance.update");
    actorId = auth.user.id;
    const actor = await prisma.user.findUnique({
      where: { id: actorId },
      select: { isSystem: true, roles: { where: { isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }], role: { isActive: true, key: "hr_manager" } }, select: { id: true } } },
    });
    if (auth.permission.isSystemAdmin || actor?.isSystem || !actor?.roles.length) return fail("فقط مدیر منابع انسانی مجاز است.", 403);
  } catch { return fail("مجوز کافی ندارید.", 403); }
  if (process.env.SAHAND_ENABLE_MONTHLY_CLOSE !== "true") {
    return fail("بستن دوره تا تکمیل آزمون یکپارچگی و فعال‌سازی آگاهانه غیرفعال است.", 409);
  }
  // A close is permitted only when the database-level guards have been installed.
  // These guards serialize writes with the period-row lock, including writes
  // performed outside the Next.js API.
  try {
    const installed = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT COUNT(*)::bigint AS count FROM pg_trigger
      WHERE tgname LIKE 'sahand_monthly_guard_%' AND NOT tgisinternal
    `;
    if (Number(installed[0]?.count ?? 0) < 16) {
      return fail("محافظ‌های دیتابیس دوره ماهانه نصب نشده‌اند؛ بستن دوره مجاز نیست.", 409);
    }
  } catch {
    return fail("تأیید محافظ‌های دیتابیس ممکن نشد.", 409);
  }
  let input: { year?: unknown; month?: unknown; action?: unknown; revision?: unknown };
  try { input = await request.json(); } catch { return fail("درخواست نامعتبر است.", 400); }
  if (!Number.isInteger(input.year) || !Number.isInteger(input.month) ||
      Number(input.year) < 1400 || Number(input.year) > 1600 ||
      Number(input.month) < 1 || Number(input.month) > 12 ||
      !Number.isSafeInteger(input.revision) || Number(input.revision) < 1 ||
      !["review", "close", "reopen"].includes(String(input.action))) {
    return fail("پارامترهای دوره نامعتبر است.", 400);
  }

  try {
    return await prisma.$transaction(async tx => {
      const rows = await tx.$queryRaw<Array<{ id: string; status: string; revision: number; calculatedAt: Date | null }>>`
        SELECT "id", "status", "revision", "calculatedAt"
        FROM "AttendanceMonthlyPeriod"
        WHERE "jalaliYear" = ${Number(input.year)} AND "jalaliMonth" = ${Number(input.month)}
        FOR UPDATE
      `;
      const period = rows[0];
      if (!period) return fail("دوره ثبت نشده است.", 404);
      if (period.revision !== input.revision) return fail("دوره تغییر کرده است؛ گزارش را تازه‌سازی کنید.", 409);
      if (input.action === "reopen") {
        if (period.status !== "CLOSED") return fail("فقط دوره بسته‌شده قابل بازگشایی است.", 409);
        await tx.attendanceMonthlyPeriod.update({
          where: { id: period.id },
          data: { status: "REOPENED", revision: { increment: 1 }, closedAt: null, closedByUserId: null, closeNote: null },
        });
        return NextResponse.json({ ok: true, status: "REOPENED" }, { headers });
      }
      if (input.action === "close") {
        if (period.status !== "PENDING_REVIEW") return fail("دوره برای بستن باید در انتظار تأیید باشد.", 409);
      } else if (period.status !== "OPEN" && period.status !== "REOPENED") {
        return fail("دوره در وضعیت قابل ارسال برای بررسی نیست.", 409);
      }
      // A historical review snapshot is not a legacy monthly summary. Never
      // allow the legacy close path to treat it as an integrated final result.
      const reviewSnapshot = await tx.monthlyWorkReviewSnapshot.findFirst({where:{periodId:period.id},select:{id:true}});
      if (reviewSnapshot) return fail("نسخه‌های بازبینی جدید هنوز به بستن قطعی دوره متصل نشده‌اند.",409);
      const overtimeDecision = await tx.scheduledOvertimeDecision.findFirst({where:{periodId:period.id},select:{id:true}});
      if (overtimeDecision) return fail("تجمیع تصمیم مستقل اضافه‌کاری هنوز فعال نیست؛ تأیید نهایی دوره مجاز نیست.",409);
      const specialDecision = await tx.specialOvertimeDecision.findFirst({where:{periodId:period.id},select:{id:true}});
      if (specialDecision) return fail("تجمیع تصمیم ساعات ویژه هنوز فعال نیست؛ تأیید نهایی دوره مجاز نیست.",409);
      // Existing monthly summaries do not yet contain the new classified buckets.
      // Recheck live records, not only old summaries, before allowing finalization.
      const bounds = await tx.attendanceMonthlyPeriod.findUniqueOrThrow({ where: { id: period.id }, select: { startsAt: true, endsAt: true } });
      const first = new Date(bounds.startsAt.getTime() + 210 * 60000);
      const exclusive = new Date(bounds.endsAt.getTime() + 210 * 60000);
      const unresolvedReturn = await tx.leaveRequest.findFirst({where:{status:"APPROVED",startAt:{lt:bounds.endsAt},endAt:{gt:bounds.startsAt},earlyReturn:{path:["status"],equals:"REVIEW_REQUIRED"}},select:{id:true}});
      if (unresolvedReturn) return fail("بازگشت زودهنگام مرخصی تعیین تکلیف نشده است.",409);
      const exceptional = await tx.exceptionalShift.findFirst({where:{status:"APPROVED",workDate:{gte:first,lt:exclusive}},select:{id:true}});
      if (exceptional) return fail("تأیید نهایی دوره دارای شیفت استثنایی تا تکمیل یکپارچگی کارکرد و مرخصی مجاز نیست.",409);
      const unintegrated = await tx.attendanceRecord.findFirst({ where: {
        requiredMinutes: 0, events: { some: {} }, OR: [
          { workDate: { gte: first, lt: exclusive } },
          { workDate: { lt: first }, lastCheckOutAt: { gt: bounds.startsAt }, firstCheckInAt: { lt: bounds.endsAt } },
        ],
      }, select: { id: true } });
      if (unintegrated) return fail("تجمیع ماهانه حضور بدون شیفت هنوز فعال نیست؛ بستن این دوره مجاز نیست.", 409);
      const employees = await tx.employeeProfile.findMany({
        where: {
          hireDate: { lt: (await tx.attendanceMonthlyPeriod.findUniqueOrThrow({ where: { id: period.id }, select: { endsAt: true } })).endsAt },
          OR: [ { terminationDate: null }, { terminationDate: { gte: (await tx.attendanceMonthlyPeriod.findUniqueOrThrow({ where: { id: period.id }, select: { startsAt: true } })).startsAt } } ],
        },
        select: { userId: true },
      });
      const summaries = await tx.monthlyWorkSummary.findMany({
        where: { periodId: period.id },
        select: { employeeUserId: true, unresolvedCount: true, calculationVersion: true, calculatedAt: true },
      });
      // The readiness policy is shared by review and final close.
      const result = assessMonthlyCloseReadiness({
        status: "PENDING_REVIEW", periodRevision: period.revision,
        calculatedAt: period.calculatedAt,
        expectedEmployeeUserIds: employees.map(e => e.userId), summaries,
      });
      if (!result.ready) return NextResponse.json({ error: "دوره آماده تأیید نیست.", reasons: result.reasons }, { status: 409, headers });
      if (input.action === "close") {
        await tx.attendanceMonthlyPeriod.update({
          where: { id: period.id },
          data: { status: "CLOSED", closedAt: new Date(), closedByUserId: actorId, revision: { increment: 1 } },
        });
        return NextResponse.json({ ok: true, status: "CLOSED" }, { headers });
      }
      await tx.attendanceMonthlyPeriod.update({ where: { id: period.id }, data: { status: "PENDING_REVIEW", revision: { increment: 1 } } });
      return NextResponse.json({ ok: true, status: "PENDING_REVIEW" }, { headers });
    }, { timeout: 30000 });
  } catch (error) { console.error("monthly status POST", error); return fail("عملیات دوره انجام نشد.", 500); }
}
