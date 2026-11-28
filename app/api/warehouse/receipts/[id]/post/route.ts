import { NextRequest } from "next/server";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { postSupplierReceipt, GoodsReceiptError } from "@/modules/warehouse/goods-receipt-service";
export async function POST(request: NextRequest, context: { params: Promise<{id:string}> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request,"warehouse.goods_receipt.approve");
    const { id } = await context.params;
    if (!/^[a-zA-Z0-9_-]{5,128}$/.test(id)) return errorResponse("شناسه رسید معتبر نیست.",400);
    const response = successResponse(await postSupplierReceipt(id,user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) {
    if(error instanceof GoodsReceiptError || error instanceof PurchaseReceiptError) return errorResponse(error.message,error.statusCode);
    return authExceptionResponse(error,"تأیید رسید ناموفق بود.");
  }
}
