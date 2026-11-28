import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { decideStationMaterialReport, StationMaterialError } from "@/modules/production/station-material-service";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.approve");
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > 2048) return errorResponse("حجم تصمیم زیاد است.", 413);
    let raw: unknown;
    try { raw = JSON.parse(text) as unknown; } catch { return errorResponse("JSON درخواست معتبر نیست.", 400); }
    const { id } = await params;
    const response = successResponse(await decideStationMaterialReport(id, raw, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) {
    if (error instanceof StationMaterialError) return errorResponse(error.message, error.statusCode);
    if (error instanceof Error && /^(شناسه|تصمیم|متن|واردکردن)/.test(error.message)) return errorResponse(error.message, 400);
    return authExceptionResponse(error, "بررسی گزارش مصرف مواد ناموفق بود.");
  }
}
