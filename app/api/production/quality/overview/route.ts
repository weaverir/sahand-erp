import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getProductionScrapOverview, ScrapAnalyticsError } from "@/modules/production/scrap-analytics-service";
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some(k => k !== "days") || params.getAll("days").length > 1) return errorResponse("فیلتر نامعتبر است.", 400);
    const days = params.get("days") ?? "30";
    if (!["7", "30", "90"].includes(days)) return errorResponse("بازه معتبر نیست.", 400);
    const response = successResponse(await getProductionScrapOverview(Number(days)));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof ScrapAnalyticsError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "دریافت تحلیل کیفیت تولید ناموفق بود.");
  }
}
