import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { cancelLinkedReceipt, GoodsReceiptError } from "@/modules/warehouse/goods-receipt-service";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
import { PurchaseError, readPurchaseJson } from "@/modules/warehouse/purchase-request-policy";
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.view");
    const { id } = await context.params;
    if (!/^[a-zA-Z0-9_-]{5,128}$/.test(id)) return errorResponse("شناسه رسید نامعتبر است.", 400);
    const response = successResponse(await cancelLinkedReceipt(id, user.id, await readPurchaseJson(request)));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof GoodsReceiptError || error instanceof PurchaseReceiptError || error instanceof PurchaseError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "لغو رسید ناموفق بود.");
  }
}
