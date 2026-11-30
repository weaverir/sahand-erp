import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { buildReviewSnapshot } from "@/modules/attendance/monthly-review-snapshot";
import { previewMonthlyWorkFromDatabase } from "@/modules/attendance/monthly-work-db";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });
/** Preview one employee in a consistent read snapshot; no summary, period, or payroll writes. */
export async function GET(request: NextRequest) {
  try { await authorizeGlobalRequest(request, "attendance.attendance.view"); }
  catch { return fail("مجوز مشاهده گزارش حضور و غیاب را ندارید.", 403); }
  const params = request.nextUrl.searchParams;
  const periodId = params.get("periodId") ?? "";
  const employeeUserId = params.get("employeeUserId") ?? "";
  if ([...params.keys()].sort().join(",") !== "employeeUserId,periodId" ||
      ![periodId, employeeUserId].every(id => /^[a-zA-Z0-9_-]{1,128}$/.test(id))) return fail("شناسه دوره یا کارمند نامعتبر است.", 400);
  try {
    const result = await prisma.$transaction(async tx => {
      const period = await tx.attendanceMonthlyPeriod.findUnique({ where: { id: periodId }, select: { id: true, revision: true, startsAt: true, endsAt: true } });
      const employee = await tx.employeeProfile.findUnique({ where: { userId: employeeUserId }, select: { userId: true } });
      if (!period || !employee) return null;
      const preview = await previewMonthlyWorkFromDatabase(periodId, employeeUserId, tx, new Date());
      // With an explicit asOf, the reader must return the extended preview.
      // Narrow the legacy/extended union before accessing private fields;
      // do not expose a partial or unexpected response as a valid preview.
      if (!("reviewRecordStates" in preview) || !("reviewExactEvidence" in preview) ||
          !("scheduledDecisionHistory" in preview)) {
        throw new Error("Extended monthly work preview unavailable");
      }
      let reviewSnapshotBasis: {revision:number;evidenceKey:string}|null = null;
      try {
        const basis = buildReviewSnapshot(preview,{periodId,employeeUserId,periodRevision:period.revision,
          firstDate:new Date(+period.startsAt+210*60000).toISOString().slice(0,10),lastDate:new Date(+period.endsAt+210*60000-86400000).toISOString().slice(0,10)});
        reviewSnapshotBasis = {revision:period.revision,evidenceKey:basis.evidenceKey};
      } catch { /* Optional preview evidence; no write authority or zero fallback. */ }
      // Internal approval/history material belongs only to the server snapshot.
      const {reviewRecordStates,reviewExactEvidence,scheduledDecisionHistory,...visible}=preview;
      void reviewRecordStates; void reviewExactEvidence; void scheduledDecisionHistory;
      return {...visible,reviewSnapshotBasis};
    }, { isolationLevel: "RepeatableRead", timeout: 30000 });
    if (!result) return fail("دوره یا کارمند یافت نشد.", 404);
    return NextResponse.json({ ...result, previewOnly: true }, { headers });
  } catch (error) {
    console.error("monthly work preview", error);
    return fail("پیش‌نمایش محاسبه امکان‌پذیر نشد.", 500);
  }
}
