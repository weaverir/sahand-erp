import { NextRequest } from "next/server";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { approveOperationStandard, OperationStandardError } from "@/modules/production/operation-standard-service";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginRequest(request);
    const { user } = await authorizeGlobalRequest(request, "production.work_order.approve");
    if ((await request.text()).trim().length) return errorResponse("تأیید استاندارد بدنه ندارد؛ داده‌های پیش‌نویس تغییر نمی‌کنند.", 400);
    const { id } = await params;
    const response = successResponse(await approveOperationStandard(id, user.id));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof OperationStandardError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "تأیید استاندارد ناموفق بود.");
  }
}
