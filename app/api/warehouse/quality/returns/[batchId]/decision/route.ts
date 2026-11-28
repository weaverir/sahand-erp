import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseQualityDecision } from "@/modules/warehouse/quality-inspection-policy";
import { decideReturnedBatchQuality, ReturnedQualityError } from "@/modules/warehouse/returned-quality-service";

export async function POST(request: NextRequest, context: { params: Promise<{ batchId: string }> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "warehouse.goods_receipt.approve");
    const { batchId } = await context.params;
    if (!/^[A-Za-z0-9_-]{5,128}$/.test(batchId)) return errorResponse("شناسه بچ برگشتی معتبر نیست.", 400);
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return errorResponse("حجم درخواست بیش از حد مجاز است.", 413);
    let json: unknown;
    try { json = JSON.parse(raw) as unknown; }
    catch { return errorResponse("ساختار JSON معتبر نیست.", 400); }
    const parsed = parseQualityDecision(json);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const response = successResponse(await decideReturnedBatchQuality(batchId, parsed.value, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof ReturnedQualityError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ثبت کنترل کیفیت بچ برگشتی ناموفق بود.");
  }
}
