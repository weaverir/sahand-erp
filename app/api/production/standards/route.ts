import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { createOperationStandard, getOperationStandardOverview, OperationStandardError } from "@/modules/production/operation-standard-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some(k => k !== "days") || params.getAll("days").length > 1) return errorResponse("فیلتر ناشناخته است.", 400);
    const days = params.get("days") ?? "30";
    if (!["7", "30", "90"].includes(days)) return errorResponse("بازه معتبر نیست.", 400);
    const response = successResponse(await getOperationStandardOverview(Number(days)));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof OperationStandardError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "دریافت استانداردهای تولید ناموفق بود.");
  }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.update");
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 4096) return errorResponse("حجم درخواست بیش از حد مجاز است.", 413);
    let raw: unknown;
    try { raw = JSON.parse(body) as unknown; } catch { return errorResponse("JSON معتبر نیست.", 400); }
    const response = successResponse(await createOperationStandard(raw, user.id), 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof OperationStandardError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ثبت پیش‌نویس استاندارد ناموفق بود.");
  }
}
