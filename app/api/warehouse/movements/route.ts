import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseWarehouseMovementQuery } from "@/modules/warehouse/warehouse-movement-query";
import { listWarehouseMovements } from "@/modules/warehouse/warehouse-movement-service";

/** Posted and draft stock movement history; strictly read-only and global-scope guarded. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.stock.view");
    let query;
    try {
      query = parseWarehouseMovementQuery(request.nextUrl.searchParams);
    } catch (error) {
      return errorResponse(error instanceof Error ? error.message : "پارامتر نامعتبر است.", 400);
    }
    return successResponse(await listWarehouseMovements(query));
  } catch (error) {
    return authExceptionResponse(error, "خطا در دریافت گردش‌های انبار.");
  }
}
