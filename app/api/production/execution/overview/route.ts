import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { ExecutionError } from "@/modules/production/execution-service";
import { getExecutionOverview } from "@/modules/production/execution-service";
function failure(error: unknown, message: string) {
  if (error instanceof ExecutionError) return errorResponse(error.message, error.statusCode);
  if (error instanceof Error && /^(مقدار|مقدار شمارشی|بدنه|فیلد|شناسه|متن|واردکردن|تاریخ|زمان|طول شیفت|کد|واحد|علت|پایان توقف|مجموع خروجی|QR)/.test(error.message)) return errorResponse(error.message, 400);
  return authExceptionResponse(error, message);
}

export async function GET(request: NextRequest) {
  try { await authorizeGlobalRequest(request, "production.work_order.view");
    const response = successResponse(await getExecutionOverview()); response.headers.set("Cache-Control", "private, no-store"); return response;
  } catch(error) { return failure(error, "اطلاعات تولید دریافت نشد."); }
}
