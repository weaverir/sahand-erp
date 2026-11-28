import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getProductionManagementOverview, ProductionOverviewError } from "@/modules/production/production-overview-service";

/** Read-only, no stock changes and no scoring or personnel actions. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    const params = new URL(request.url).searchParams;
    if ([...params.keys()].some(key => key !== "days") || params.getAll("days").length > 1) {
      return errorResponse("پارامتر گزارش نامعتبر است.", 400);
    }
    const days = params.get("days") ?? "30";
    if (!["7", "30", "90"].includes(days)) return errorResponse("بازه گزارش نامعتبر است.", 400);
    const result = successResponse(await getProductionManagementOverview(Number(days)));
    result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch (error) {
    if (error instanceof ProductionOverviewError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "دریافت داشبورد تولید ناموفق بود.");
  }
}
