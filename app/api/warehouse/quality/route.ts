import { NextRequest } from "next/server";
import { successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { listQualityInspectionBatches } from "@/modules/warehouse/quality-inspection-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "warehouse.goods_receipt.view");
    const response = successResponse(await listQualityInspectionBatches());
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return authExceptionResponse(error, "دریافت فهرست کنترل کیفیت ناموفق بود."); }
}
