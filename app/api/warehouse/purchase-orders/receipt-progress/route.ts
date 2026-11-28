import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { readPurchaseReceiptProgress } from "@/modules/warehouse/purchase-receipt-service";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
export async function GET(request: NextRequest) {
  try {
    const { user } = await authorizeGlobalRequest(request, "warehouse.purchase_order.view");
    const q = request.nextUrl.searchParams;
    if ([...q.keys()].length !== 1 || !q.has("requestId")) return errorResponse("فیلتر سفارش نامعتبر است.", 400);
    const response = successResponse(await readPurchaseReceiptProgress(user.id, q.get("requestId")));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof PurchaseReceiptError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "دریافت وضعیت سفارش ناموفق بود.");
  }
}
