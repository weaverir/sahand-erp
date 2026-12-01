import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { encryptReferenceImage } from "@/libs/attendance/biometric-crypto";
import { localFaceRequest } from "@/libs/attendance/local-face-client";
import { assertSameOriginRequest, authorizeGlobalRequest, RequestOriginError } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { isPlainObject } from "@/modules/attendance/attendance-utils";

const headers = { "Cache-Control": "no-store, private" };
const CONSENT_VERSION = "attendance-face-v1";
const MAX_BODY = 820_000;
const metadata = { id: true, userId: true, isActive: true, enrolledAt: true, updatedAt: true, consentAcceptedAt: true, consentVersion: true } as const;
class FaceProfileError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}
function respond(data: object, status = 200) { return Response.json({ success: true, data }, { status, headers }); }
function fail(error: string, status: number) { return Response.json({ success: false, error }, { status, headers }); }
function handleError(error: unknown) {
  if (error instanceof FaceProfileError || error instanceof RequestOriginError || error instanceof AuthError || error instanceof PermissionDeniedError) return fail(error.message, error.statusCode);
  // Do not log raw database errors, biometric input or service payloads.
  return fail("عملیات تصویر مرجع انجام نشد؛ وضعیت سرویس و پایگاه داده را بررسی کنید.", 500);
}
function secure(request: NextRequest) {
  if (request.nextUrl.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)) throw new FaceProfileError("مدیریت چهره فقط از طریق HTTPS یا localhost مجاز است.", 403);
}
async function readBody(request: NextRequest) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new FaceProfileError("نوع درخواست معتبر نیست.", 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) throw new FaceProfileError("حجم تصویر زیاد است.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new FaceProfileError("درخواست خالی است.");
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); throw new FaceProfileError("حجم تصویر زیاد است.", 413); }
    chunks.push(value);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new FaceProfileError("درخواست معتبر نیست."); }
  if (!isPlainObject(body)) throw new FaceProfileError("درخواست معتبر نیست.");
  return body;
}
function getUserId(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 128) throw new FaceProfileError("شناسه پرسنل معتبر نیست.");
  return value.trim();
}
function decodeImage(value: unknown, mime: unknown) {
  if (mime !== "image/jpeg" || typeof value !== "string") throw new FaceProfileError("تصویر JPEG ثبت‌شده با دوربین الزامی است.");
  const encoded = value.replace(/^data:image\/jpeg;base64,/, "");
  if (!encoded || encoded.length > 800_000 || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new FaceProfileError("تصویر معتبر نیست یا حجم آن زیاد است.");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < 3 || bytes.length > 600_000 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw new FaceProfileError("محتوای JPEG معتبر نیست.");
  return { bytes, encoded };
}
const employeeSelect = { id: true, isActive: true, employeeProfile: { select: { id: true, employmentStatus: true } } } as const;
function eligible(employee: { isActive: boolean; employeeProfile: { employmentStatus: string } | null } | null) {
  return !!employee?.isActive && !!employee.employeeProfile && ["ACTIVE", "ON_LEAVE"].includes(employee.employeeProfile.employmentStatus);
}
function enrollmentEnabled() { return process.env.ATTENDANCE_FACE_ENROLLMENT_ENABLED === "true"; }
function enrollmentBlocker(employee: Parameters<typeof eligible>[0], self: boolean): string | null {
  if (!enrollmentEnabled()) return "ثبت مرجع غیرفعال است؛ ATTENDANCE_FACE_ENROLLMENT_ENABLED=true را در .env تنظیم و هر دو سرور را مجدداً اجرا کنید.";
  if (self) return "ثبت چهره خودتان مجاز نیست؛ مدیر مجاز دیگری باید هویت حضوری را بررسی کند.";
  if (!eligible(employee)) return "حساب فعال و پرونده با وضعیت فعال یا مرخصی لازم است.";
  const key = process.env.ATTENDANCE_BIOMETRIC_KEY_V1;
  if (!key || Buffer.from(key, "base64").length !== 32) return "کلید رمزنگاری ATTENDANCE_BIOMETRIC_KEY_V1 تنظیم نشده یا نامعتبر است؛ کلید قبلی را تغییر ندهید.";
  if ((process.env.LOCAL_FACE_SERVICE_KEY?.length ?? 0) < 32) return "کلید ارتباط سرویس چهره LOCAL_FACE_SERVICE_KEY تنظیم نشده یا نامعتبر است.";
  return null;
}

// Metadata only. The reference photograph and its encrypted bytes are never returned.
export async function GET(request: NextRequest) {
  try {
    secure(request);
    const { user: actor } = await authorizeGlobalRequest(request, "hr.personnel.update");
    const userId = getUserId(request.nextUrl.searchParams.get("userId"));
    const employee = await prisma.user.findUnique({ where: { id: userId }, select: employeeSelect });
    if (!employee?.employeeProfile) throw new FaceProfileError("پرونده پرسنلی پیدا نشد.", 404);
    const profile = await prisma.faceIdentityProfile.findUnique({ where: { userId }, select: metadata });
    const blocker = enrollmentBlocker(employee, actor.id === userId);
    return respond({ profile, canEnroll: blocker === null, blocker, enrollmentEnabled: enrollmentEnabled(), selfEnrollment: actor.id === userId });
  } catch (error) { return handleError(error); }
}

export async function POST(request: NextRequest) {
  try {
    secure(request);
    assertSameOriginRequest(request);
    const { user: actor } = await authorizeGlobalRequest(request, "hr.personnel.update");
    if (!enrollmentEnabled()) throw new FaceProfileError("ثبت مرجع چهره هنوز فعال نشده است.", 403);
    const body = await readBody(request);
    const userId = getUserId(body.userId);
    if (actor.id === userId) throw new FaceProfileError("ثبت چهره خود توسط همان حساب مجاز نیست؛ مدیر مجاز دیگری باید حضور و هویت فرد را بررسی کند.", 403);
    if (body.consentAccepted !== true || body.consentVersion !== CONSENT_VERSION || body.identityChecked !== true) throw new FaceProfileError("تأیید هویت حضوری و ثبت رضایت مستند الزامی است.");
    const employee = await prisma.user.findUnique({ where: { id: userId }, select: employeeSelect });
    if (!eligible(employee)) throw new FaceProfileError("حساب فعال و پرونده مجاز برای ثبت چهره پیدا نشد.", 409);
    const blocker = enrollmentBlocker(employee, false);
    if (blocker) throw new FaceProfileError(blocker, 503);
    const { bytes, encoded } = decodeImage(body.referenceImageBase64, body.referenceImageMimeType);
    let result: { mode?: string; qualityOk?: boolean; faceCount?: number; attendanceAuthorized?: boolean };
    try { result = await localFaceRequest("/v1/enrollment/quality", { referenceImageBase64: encoded, consentAccepted: true }); }
    catch { throw new FaceProfileError("ارتباط با سرویس کنترل کیفیت ناموفق بود؛ اجرای Python، یکسان بودن کلید ارتباط و فعال بودن ثبت مرجع در .env هر دو سرور را بررسی کنید. تصویر ذخیره نشد.", 503); }
    if (result?.mode !== "ENROLLMENT_QUALITY_ONLY" || result.attendanceAuthorized !== false) throw new FaceProfileError("پاسخ سرویس کیفیت نامعتبر است.", 503);
    if (result.qualityOk !== true || result.faceCount !== 1) throw new FaceProfileError("کیفیت تصویر مناسب نیست؛ یک چهره، نور کافی و تصویر واضح لازم است.", 422);
    let encrypted: ReturnType<typeof encryptReferenceImage>;
    try { encrypted = encryptReferenceImage(bytes); }
    catch { throw new FaceProfileError("رمزنگاری مرجع ناموفق بود؛ کلید موجود را بررسی کنید. هیچ تصویری ذخیره نشد.", 503); }
    const now = new Date();
    const profile = await prisma.$transaction(async tx => {
      const fresh = await tx.user.findUnique({ where: { id: userId }, select: employeeSelect });
      if (!eligible(fresh)) throw new FaceProfileError("وضعیت پرونده تغییر کرده است.", 409);
      const previous = await tx.faceIdentityProfile.findUnique({ where: { userId }, select: metadata });
      // Reject stale forms, including a concurrent deletion or replacement.
      if (body.expectedRevision !== (previous?.updatedAt.toISOString() ?? null)) throw new FaceProfileError("وضعیت تصویر مرجع تغییر کرده است؛ دوباره وضعیت را دریافت کنید.", 409);
      const values = {
        referenceImageEncrypted: encrypted.encrypted, referenceImageIv: encrypted.iv,
        referenceImageAuthTag: encrypted.authTag, referenceImageMimeType: "image/jpeg",
        encryptionKeyVersion: encrypted.keyVersion, consentAcceptedAt: now, consentVersion: CONSENT_VERSION,
        enrolledByUserId: actor.id, isActive: true, enrolledAt: now,
      };
      const saved = await tx.faceIdentityProfile.upsert({ where: { userId }, create: { userId, ...values }, update: values, select: metadata });
      await tx.organizationAuditLog.create({ data: { actorUserId: actor.id, entityType: "FaceIdentityProfile", entityId: saved.id, action: previous ? "FACE_REFERENCE_REPLACED" : "FACE_REFERENCE_ENROLLED", afterData: { userId, consentVersion: CONSENT_VERSION, identityChecked: true } } });
      return saved;
    }, { isolationLevel: "Serializable" });
    return respond({ profile, message: "تصویر مرجع رمزنگاری‌شده ثبت شد؛ ثبت تردد فعال نشده است." }, 201);
  } catch (error) { return handleError(error); }
}

// Erase the active reference when consent is withdrawn, without deleting personnel or attendance records.
export async function DELETE(request: NextRequest) {
  try {
    secure(request);
    assertSameOriginRequest(request);
    const { user: actor } = await authorizeGlobalRequest(request, "hr.personnel.update");
    const body = await readBody(request);
    const userId = getUserId(body.userId);
    if (body.confirmDelete !== true) throw new FaceProfileError("تأیید حذف تصویر مرجع الزامی است.");
    await prisma.$transaction(async tx => {
      const previous = await tx.faceIdentityProfile.findUnique({ where: { userId }, select: metadata });
      if (!previous) return;
      if (body.expectedRevision !== previous.updatedAt.toISOString()) throw new FaceProfileError("وضعیت تصویر مرجع تغییر کرده است؛ دوباره وضعیت را دریافت کنید.", 409);
      await tx.faceIdentityProfile.delete({ where: { userId } });
      await tx.organizationAuditLog.create({ data: { actorUserId: actor.id, entityType: "FaceIdentityProfile", entityId: previous.id, action: "FACE_REFERENCE_ERASED", afterData: { userId } } });
    }, { isolationLevel: "Serializable" });
    return respond({ profile: null, message: "تصویر مرجع از پایگاه داده جاری حذف شد." });
  } catch (error) { return handleError(error); }
}
