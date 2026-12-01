import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { prisma } from "@/libs/prisma";
import { decryptReferenceImage } from "@/libs/attendance/biometric-crypto";
import { localFaceRequest } from "@/libs/attendance/local-face-client";
import { assertSameOriginRequest, authorizeRequest, RequestOriginError } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";

const headers = { "Cache-Control": "no-store, private" };
const MAX_BODY = 810_000;
function failure(error: string, status: number) { return Response.json({ error }, { status, headers }); }
const meta = { id: true, userId: true, updatedAt: true, isActive: true, consentAcceptedAt: true, consentVersion: true, referenceImageMimeType: true } as const;
const eligible = (p: { isActive: boolean; consentAcceptedAt: Date | null; consentVersion: string | null; referenceImageMimeType: string } | null) => !!p?.isActive && !!p.consentAcceptedAt && p.consentVersion === "attendance-face-v1" && p.referenceImageMimeType === "image/jpeg";

export async function POST(request: NextRequest) {
  if (process.env.ATTENDANCE_FACE_SELF_TEST_ENABLED !== "true") return failure("آزمایش مرجع غیرفعال است.", 404);
  if (request.nextUrl.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)) return failure("HTTPS لازم است.", 403);
  let plain: Buffer | undefined;
  try {
    assertSameOriginRequest(request);
    const auth = await authorizeRequest(request, "attendance.attendance.create");
    if (!auth.assignmentId) return failure("مسئولیت فعال لازم است.", 403);
    const now = new Date();
    const assignment = await prisma.employeeAssignment.findFirst({ where: { id: auth.assignmentId, userId: auth.user.id, status: "ACTIVE", startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, select: { id: true } });
    const employee = await prisma.user.findUnique({ where: { id: auth.user.id }, select: { isActive: true, employeeProfile: { select: { employmentStatus: true } } } });
    if (!assignment || !employee?.isActive || !["ACTIVE", "ON_LEAVE"].includes(employee.employeeProfile?.employmentStatus ?? "")) return failure("پرونده یا انتصاب فعال لازم است.", 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return failure("درخواست نامعتبر است.", 415);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return failure("حجم تصویر زیاد است.", 413);
    const reader = request.body?.getReader();
    if (!reader) return failure("درخواست خالی است.", 400);
    let size = 0; const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); return failure("حجم تصویر زیاد است.", 413); }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body) || body.consentAccepted !== true) return failure("رضایت آزمایش الزامی است.", 400);
    const start = body.operation === "start";
    const step = body.operation === "step";
    const allowed = start ? ["operation", "consentAccepted"] : ["operation", "consentAccepted", "token", "step", "frameBase64"];
    if ((!start && !step) || Object.keys(body).some(k => !allowed.includes(k))) return failure("درخواست نامعتبر است.", 400);
    if (step && (typeof body.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token) || !Number.isInteger(body.step) || body.step < 1 || body.step > 4 || typeof body.frameBase64 !== "string" || !body.frameBase64.length || body.frameBase64.length > 800_000 || body.frameBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.frameBase64))) return failure("فریم نامعتبر است.", 400);
    const profile = await prisma.faceIdentityProfile.findUnique({ where: { userId: auth.user.id }, select: meta });
    if (!profile || !eligible(profile)) return failure("مرجع JPEG و رضایت معتبر در پرونده خودتان ثبت نشده است.", 409);
    const subjectId = createHash("sha256").update(JSON.stringify([auth.user.id, profile.id, profile.updatedAt.toISOString()])).digest("hex");
    let payload: object;
    if (start) {
      const current = await prisma.faceIdentityProfile.findUnique({ where: { userId: auth.user.id } });
      if (!current || !eligible(current) || current.id !== profile.id || current.updatedAt.getTime() !== profile.updatedAt.getTime()) return failure("مرجع تغییر کرده؛ دوباره شروع کنید.", 409);
      plain = decryptReferenceImage({ encrypted: current.referenceImageEncrypted, iv: current.referenceImageIv, authTag: current.referenceImageAuthTag, keyVersion: current.encryptionKeyVersion });
      if (!plain.length || plain.length > 600_000) return failure("حجم مرجع معتبر نیست.", 409);
      payload = { operation: "start", subjectId, consentAccepted: true, referenceImageBase64: plain.toString("base64") };
    } else {
      payload = { operation: "step", subjectId, consentAccepted: true, token: body.token, step: body.step, frameBase64: body.frameBase64 };
    }
    const data = await localFaceRequest<{ attendanceAuthorized?: boolean; done?: boolean; livenessPassed?: boolean }>("/v1/diagnostics/enrolled", payload);
    if (!data || data.attendanceAuthorized !== false || typeof data.done !== "boolean" || (data.done && data.livenessPassed !== false)) return failure("پاسخ آزمایش نامعتبر است.", 503);
    const latest = await prisma.faceIdentityProfile.findUnique({ where: { userId: auth.user.id }, select: meta });
    if (!latest || !eligible(latest) || latest.id !== profile.id || latest.updatedAt.getTime() !== profile.updatedAt.getTime()) return failure("مرجع تغییر کرده؛ دوباره شروع کنید.", 409);
    return Response.json(data, { headers });
  } catch (error) {
    if (error instanceof AuthError || error instanceof PermissionDeniedError || error instanceof RequestOriginError) return failure(error.message, error.statusCode);
    if (error instanceof SyntaxError) return failure("JSON نامعتبر است.", 400);
    return failure("آزمایش مرجع ناموفق بود؛ سرویس Python، مدل‌ها و کلید رمزنگاری را بررسی کنید.", 503);
  } finally { plain?.fill(0); }
}
