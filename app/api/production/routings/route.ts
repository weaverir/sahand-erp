import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getRoutingOverview, createRoutingDraft, RoutingError } from "@/modules/production/routing-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    if (request.nextUrl.search) return errorResponse("فیلتر ناشناخته است.", 400);
    const response = successResponse(await getRoutingOverview());
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof RoutingError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "خواندن فرآیندهای تولید ناموفق بود.");
  }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.update");
    const body = await request.text();
    if (Buffer.byteLength(body, "utf8") > 18000) return errorResponse("درخواست بیش از اندازه است.", 413);
    let raw: unknown;
    try { raw = JSON.parse(body) as unknown; } catch { return errorResponse("بدنه JSON نامعتبر است.", 400); }
    const response = successResponse(await createRoutingDraft(raw, user.id), 201);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof RoutingError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "ثبت مسیر تولید ناموفق بود.");
  }
}
