import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseWarehouseQuery } from "@/modules/warehouse/warehouse-query-policy";
import { listWarehouseReservations } from "@/modules/warehouse/warehouse-read-service";

/** Active reservation audit trail. Does not create, cancel or edit reservations. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.stock.view");
    let query;
    try {
      query = parseWarehouseQuery(request.nextUrl.searchParams);
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : "پارامترهای نامعتبر", 400);
    }
    if (query.itemType) return errorResponse("فیلتر نوع کالا در گزارش رزرو پشتیبانی نمی‌شود.", 400);
    return successResponse(await listWarehouseReservations(query));
  } catch (error) {
    return authExceptionResponse(error, "خطا در دریافت گزارش رزروها.");
  }
}
