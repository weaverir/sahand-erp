import { NextRequest, NextResponse } from "next/server";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { prisma } from "@/libs/prisma";
import { buildOversightReport, parseOversightQuery, LETTER_LIMIT, REFERRAL_LIMIT, OversightCapacityError } from "@/modules/correspondence/oversight-analytics";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: NextRequest) {
  try {
    const { permission } = await authorizeGlobalRequest(request, "correspondence.oversight.view");
    if (permission.isSystemAdmin) return NextResponse.json({ error: "دسترسی نظارتی مستقل منابع انسانی لازم است." }, { status: 403, headers });
    const now = new Date();
    const { filter, start, end } = parseOversightQuery(request.nextUrl.searchParams, now);
    const report = await prisma.$transaction(async tx => {
      const letters = await tx.correspondenceLetter.findMany({ where: { createdAt: { gte: start, lt: end, lte: now } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: LETTER_LIMIT + 1, select: { id: true, subject: true, status: true, priority: true, createdAt: true, currentReviewerAssignmentId: true, revisionPending: true } });
      if (letters.length > LETTER_LIMIT) throw new OversightCapacityError("تعداد نامه‌ها بیش از حد مجاز است؛ بازه تاریخ را کوتاه‌تر کنید.");
      const referrals = letters.length ? await tx.correspondenceReferral.findMany({ where: { letter: { createdAt: { gte: start, lt: end, lte: now } }, createdAt: { lte: now } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: REFERRAL_LIMIT + 1, select: { id: true, letterId: true, targetUserId: true, targetName: true, targetUnit: true, status: true, createdAt: true, dueAt: true, repliedAt: true } }) : [];
      if (referrals.length > REFERRAL_LIMIT) throw new OversightCapacityError("تعداد پاراف‌ها بیش از حد مجاز است؛ بازه تاریخ را کوتاه‌تر کنید.");
      const ids = [...new Set(letters.flatMap(l => l.currentReviewerAssignmentId ? [l.currentReviewerAssignmentId] : []))];
      const reviewers = ids.length ? await tx.employeeAssignment.findMany({ where: { id: { in: ids } }, select: { id: true, user: { select: { fullName: true } }, organizationUnit: { select: { name: true } } } }) : [];
      return buildOversightReport(letters, referrals, reviewers, filter, now);
    }, { isolationLevel: "RepeatableRead" });
    return NextResponse.json(report, { headers });
  } catch (error) {
    const status = error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 400 || status === 422 ? (error as Error).message : status === 500 ? "خطای داخلی در دریافت گزارش." : "دسترسی ندارید." }, { status, headers });
  }
}
