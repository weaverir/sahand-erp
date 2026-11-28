import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { MrpPurchaseError, parseMrpPurchaseQuery } from "@/modules/warehouse/mrp-purchase-policy";
import { PurchaseError } from "@/modules/warehouse/purchase-request-policy";
import { OrderError } from "@/modules/warehouse/purchase-order-policy";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
import { readMrpPurchases } from "@/modules/warehouse/mrp-purchase-service";
export async function GET(request: NextRequest) {
  try {
    const { user } = await authorizeGlobalRequest(request, "production.work_order.view");
    const result = await readMrpPurchases(user.id, parseMrpPurchaseQuery(request.nextUrl.searchParams));
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    const response = error instanceof MrpPurchaseError ? errorResponse(error.message, error.statusCode) : error instanceof PurchaseError || error instanceof OrderError || error instanceof PurchaseReceiptError ? errorResponse("سوابق خرید ناسازگار است؛ بررسی دستی لازم است.", 409) : authExceptionResponse(error, "بررسی خریدهای جاری ناموفق بود.");
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
