import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseWarehouseQuery } from "@/modules/warehouse/warehouse-query-policy";
import { listWarehouseAvailability } from "@/modules/warehouse/warehouse-read-service";

/** Warehouse stock ledger view only. No writes and no runtime segment config. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.stock.view");
    let query;
    try {
      query = parseWarehouseQuery(request.nextUrl.searchParams);
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : "پارامترهای نامعتبر", 400);
    }
    return successResponse(await listWarehouseAvailability(query));
  } catch (error) {
    return authExceptionResponse(error, "خطا در دریافت گزارش موجودی انبار.");
  }
}
