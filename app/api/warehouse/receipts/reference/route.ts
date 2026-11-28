import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getSupplierReceiptReferences, GoodsReceiptError } from "@/modules/warehouse/goods-receipt-service";
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.goods_receipt.view");
    const response = successResponse(await getSupplierReceiptReferences());
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) {
    if(error instanceof GoodsReceiptError) return errorResponse(error.message,error.statusCode);
    return authExceptionResponse(error,"دریافت اطلاعات مرجع رسید ناموفق بود.");
  }
}
