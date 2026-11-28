import { NextRequest } from "next/server";

import { errorResponse, successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import {
  assertSameOriginRequest,
  authorizeGlobalRequest,
} from "@/modules/auth/auth.middleware";
import { BomInputError, approveDraftBom } from "@/modules/mrp/bom-draft-service";



export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    assertSameOriginRequest(request);
    await authorizeGlobalRequest(request, "items.items.view");
    const { user } = await authorizeGlobalRequest(request, "production.work_order.approve");
    const { id } = await params;
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
      return errorResponse("شناسه BOM معتبر نیست.", 400);
    }
    const result = await approveDraftBom(id, user.id);
    const response = successResponse(result);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof BomInputError) return errorResponse(error.message, error.statusCode);
    return authExceptionResponse(error, "تأیید BOM انجام نشد.");
  }
}
