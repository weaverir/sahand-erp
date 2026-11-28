import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { proposeScrapCause, ScrapAnalyticsError } from "@/modules/production/scrap-analytics-service";
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.view");
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > 4096) return errorResponse("حجم گزارش زیاد است.", 413);
    let raw: unknown;
    try { raw = JSON.parse(text) as unknown; } catch { return errorResponse("JSON معتبر نیست.", 400); }
    const response = successResponse(await proposeScrapCause(raw, user.id), 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof ScrapAnalyticsError) return errorResponse(error.message, error.statusCode);
    if (error instanceof Error && /^(فیلد|علت|نوع|شناسه|متن|واردکردن)/.test(error.message)) return errorResponse(error.message, 400);
    return authExceptionResponse(error, "ثبت علت ضایعات ناموفق بود.");
  }
}
