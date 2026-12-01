import { faceMatchEnabled, secureAttendanceRequest } from "@/libs/attendance/face-match-policy";
import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { assertSameOriginRequest, authorizeRequest, RequestOriginError } from "@/modules/auth/auth.middleware";
import { localFaceRequest } from "@/libs/attendance/local-face-client";
import { createHash, timingSafeEqual } from "node:crypto";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";

export async function POST(request: NextRequest) {
  if (!faceMatchEnabled()) return Response.json({ error: "ثبت تردد با تطبیق چهره غیرفعال است." }, { status: 503, headers: { "Cache-Control": "no-store, private" } });
  if (!secureAttendanceRequest(request)) return Response.json({ error: "اتصال HTTPS معتبر لازم است." }, { status: 403, headers: { "Cache-Control": "no-store, private" } });
  try {
    assertSameOriginRequest(request);
    const { user, assignmentId } = await authorizeRequest(request, "attendance.attendance.create");
    const body = await request.json();
    if (typeof body?.challengeId !== "string" || typeof body?.nonce !== "string")
      return Response.json({ error: "درخواست نامعتبر است." }, { status: 400 });
    const challenge = await prisma.attendanceChallenge.findUnique({ where: { id: body.challengeId } });
    if (!challenge || challenge.userId !== user.id || challenge.employeeAssignmentId !== assignmentId || challenge.status !== "OPEN" ||
        challenge.consumedAt || challenge.expiresAt <= new Date())
      return Response.json({ error: "چالش معتبر نیست." }, { status: 403 });
    const digest = createHash("sha256").update(body.nonce).digest();
    const expected = Buffer.from(challenge.nonceHash, "hex");
    if (expected.length !== digest.length || !timingSafeEqual(expected, digest))
      return Response.json({ error: "چالش معتبر نیست." }, { status: 403 });
    const data = await localFaceRequest<{ sessionToken: string; expiresInSeconds: number }>("/v1/sessions", {
      challengeId: challenge.id, challengeNonce: body.nonce,
      subjectId: user.id, action: challenge.action,
    });
    return Response.json(data, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestOriginError || error instanceof AuthError || error instanceof PermissionDeniedError) return Response.json({ error: error.message }, { status: error.statusCode, headers: { "Cache-Control": "no-store, private" } });
    return Response.json({ error: "ایجاد نشست داخلی ناموفق بود." }, { status: 503 });
  }
}
