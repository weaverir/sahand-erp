import { NextRequest } from "next/server";
import { assertSameOriginRequest, authorizeGlobalRequest, RequestOriginError } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { localFaceRequest } from "@/libs/attendance/local-face-client";

const headers = { "Cache-Control": "no-store, private" };
const MAX_BODY = 810_000;
function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function POST(request: NextRequest) {
  // This experimental route is intentionally not available through the phone/LAN.
  if (process.env.LOCAL_FACE_DIAGNOSTICS !== "true" ||
      !["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)) {
    return failure("آزمایش محلی چهره غیرفعال است.", 404);
  }
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "hr.personnel.update");
    if (!request.headers.get("content-type")?.startsWith("application/json")) return failure("درخواست نامعتبر است.", 415);
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return failure("حجم تصویر زیاد است.", 413);
    const reader = request.body?.getReader();
    if (!reader) return failure("درخواست خالی است.", 400);
    let size = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); return failure("حجم تصویر زیاد است.", 413); }
      chunks.push(value);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const valid = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 800_000 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
    if (body?.consentAccepted !== true) return failure("رضایت آزمایش الزامی است.", 400);
    let payload: object;
    if (body.operation === "start") {
      payload = { operation: "start", subjectId: user.id, consentAccepted: true };
    } else if (body.operation === "step" && typeof body.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(body.token) && Number.isInteger(body.step) && body.step >= 1 && body.step <= 4 && valid(body.frameBase64)) {
      payload = { operation: "step", subjectId: user.id, consentAccepted: true, token: body.token, step: body.step, frameBase64: body.frameBase64 };
    } else return failure("درخواست آزمایش نامعتبر است.", 400);
    const data = await localFaceRequest<object>("/v1/diagnostics/pad", payload);
    return Response.json(data, { headers });
  } catch (error) {
    if (error instanceof AuthError || error instanceof PermissionDeniedError || error instanceof RequestOriginError) return failure(error.message, error.statusCode);
    if (error instanceof SyntaxError) return failure("JSON نامعتبر است.", 400);
    // No photos, feature vectors or service secrets in errors or logs.
    return failure("سرویس آزمایش چهره در دسترس نیست؛ اجرای Python، کلید مشترک و فایل مدل‌ها را بررسی کنید.", 503);
  }
}
