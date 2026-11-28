import { NextRequest } from "next/server";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseGoodsReceiptDraft } from "@/modules/warehouse/goods-receipt-policy";
import { createSupplierReceiptDraft, GoodsReceiptError, listSupplierReceipts } from "@/modules/warehouse/goods-receipt-service";
const MAX_BODY = 16000;
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.goods_receipt.view");
    const response = successResponse({ receipts: await listSupplierReceipts() });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return authExceptionResponse(error, "دریافت رسیدها ناموفق بود."); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.create");
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY) return errorResponse("حجم درخواست بیش از حد مجاز است.",413);
    let parsedJson: unknown;
    try { parsedJson = JSON.parse(raw) as unknown; } catch { return errorResponse("فرمت JSON معتبر نیست.",400); }
    const parsed = parseGoodsReceiptDraft(parsedJson);
    if (!parsed.ok) return errorResponse(parsed.error,400);
    const response = successResponse(await createSupplierReceiptDraft(parsed.value,user.id),201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) {
    if (error instanceof GoodsReceiptError || error instanceof PurchaseReceiptError) return errorResponse(error.message,error.statusCode);
    return authExceptionResponse(error,"ثبت پیش‌نویس رسید ناموفق بود.");
  }
}
