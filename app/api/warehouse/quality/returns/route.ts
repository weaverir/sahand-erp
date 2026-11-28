import { NextRequest } from "next/server";
import { successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { listReturnedQualityBatches } from "@/modules/warehouse/returned-quality-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.goods_receipt.view");
    const response = successResponse(await listReturnedQualityBatches());
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return authExceptionResponse(error, "دریافت کنترل کیفیت مواد برگشتی ناموفق بود."); }
}
