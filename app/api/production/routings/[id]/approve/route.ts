import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { approveRoutingVersion, RoutingError } from "@/modules/production/routing-service";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.approve");
    if ((await request.text()).trim()) return errorResponse("تأیید نباید بدنه داشته باشد.", 400);
    const { id } = await params;
    const response = successResponse(await approveRoutingVersion(id, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof RoutingError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "تصویب مسیر تولید ناموفق بود.");
  }
}
