import { NextRequest, NextResponse } from "next/server";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { referralDeadlineState } from "@/modules/correspondence/parallel-policy";
import { prisma } from "@/libs/prisma";
export async function GET(request: NextRequest) {
  try {
    const { permission } = await authorizeGlobalRequest(request, "correspondence.oversight.view");
    if (permission.isSystemAdmin) return NextResponse.json({ error: "دسترسی نظارتی مستقل منابع انسانی لازم است." }, { status: 403 });
    const now = new Date();
    const id = request.nextUrl.searchParams.get("id");
    if (id) {
      const letter = await prisma.correspondenceLetter.findUnique({ where: { id }, include: { actions: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] }, referrals: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
      if (!letter) return NextResponse.json({ error: "نامه یافت نشد." }, { status: 404 });
      return NextResponse.json({ letter: { ...letter, referrals: letter.referrals.map(r => ({ ...r, deadlineState: referralDeadlineState(r, now) })) } }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const page = Number(request.nextUrl.searchParams.get("page") ?? "1");
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000) return NextResponse.json({ error: "صفحه نامعتبر است." }, { status: 400 });
    const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 200);
    const overdueOnly = request.nextUrl.searchParams.get("overdue") === "1";
    const overdueWhere = { status: "PENDING" as const, dueAt: { lte: now } };
    const where = { ...(q ? { subject: { contains: q, mode: "insensitive" as const } } : {}), ...(overdueOnly ? { referrals: { some: overdueWhere } } : {}) };
    const [letters, total, counts, overdueCount] = await prisma.$transaction([
      prisma.correspondenceLetter.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 30, take: 30, select: { id: true, subject: true, status: true, priority: true, createdAt: true } }),
      prisma.correspondenceLetter.count({ where }),
      prisma.correspondenceLetter.groupBy({ by: ["status"], orderBy: { status: "asc" }, _count: { _all: true } }),
      prisma.correspondenceReferral.count({ where: overdueWhere }),
    ], { isolationLevel: "RepeatableRead" });
    return NextResponse.json({ letters, total, counts, overdueCount }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : "دسترسی ندارید." }, { status });
  }
}
