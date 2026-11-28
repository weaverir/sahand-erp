import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest, authorizeRequest } from "@/modules/auth/auth.middleware";
import { getStationMaterialOverview, submitStationMaterialReport, StationMaterialError } from "@/modules/production/station-material-service";

function errorReply(error: unknown, fallback: string) {
  if (error instanceof StationMaterialError) return errorResponse(error.message, error.statusCode);
  if (error instanceof Error && /^(گزارش|ردیف|فیلد|ماده|شناسه|مقدار|مصرف|واردکردن|متن|تمام|همه|سابقه)/.test(error.message)) return errorResponse(error.message, 400);
  return authExceptionResponse(error, fallback);
}
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    const search = new URL(request.url).searchParams;
    if ([...search.keys()].some(key => key !== "page") || search.getAll("page").length > 1) return errorResponse("پارامتر صفحه نامعتبر است.", 400);
    const rawPage = search.get("page") ?? "1";
    if (!/^[1-9][0-9]{0,2}$/.test(rawPage)) return errorResponse("شماره صفحه معتبر نیست.", 400);
    const response = successResponse(await getStationMaterialOverview(Number(rawPage)));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) { return errorReply(error, "دریافت گزارش مصرف تولید ناموفق بود."); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeRequest(request, "production.work_order.view");
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 24000) return errorResponse("حجم گزارش زیاد است.", 413);
    let raw: unknown;
    try { raw = JSON.parse(body) as unknown; } catch { return errorResponse("JSON درخواست معتبر نیست.", 400); }
    const response = successResponse(await submitStationMaterialReport(raw, user.id), 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch(error) { return errorReply(error, "ثبت گزارش مصرف مواد ناموفق بود."); }
}
