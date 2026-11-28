import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeRequest } from "@/modules/auth/auth.middleware";
import { ExecutionError } from "@/modules/production/execution-service";
import { peerVerifyStationHandoff } from "@/modules/production/execution-service";
async function readBody(request: NextRequest): Promise<unknown> {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > 4096) throw new ExecutionError("حجم درخواست زیاد است.", 413);
  try { return JSON.parse(raw) as unknown; }
  catch { throw new ExecutionError("JSON درخواست معتبر نیست.", 400); }
}
function failure(error: unknown, message: string) {
  if (error instanceof ExecutionError) return errorResponse(error.message, error.statusCode);
  if (error instanceof Error && /^(مقدار|مقدار شمارشی|بدنه|فیلد|شناسه|متن|واردکردن|تاریخ|زمان|طول شیفت|کد|واحد|علت|پایان توقف|مجموع خروجی|QR|برای اصلاح|علت اصلاح)/.test(error.message)) return errorResponse(error.message, 400);
  return authExceptionResponse(error, message);
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try { assertSameOriginRequest(request); const { user } = await authorizeRequest(request, "production.work_order.view");
    const { id } = await params; return successResponse(await peerVerifyStationHandoff(id, await readBody(request), user.id));
  } catch(error) { return failure(error, "ثبت عملیات ایستگاه ناموفق بود."); }
}
