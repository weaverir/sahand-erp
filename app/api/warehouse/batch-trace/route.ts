import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { readBatchTrace } from "@/modules/warehouse/batch-trace-service";
import { BatchTraceError,parseBatchTraceQuery } from "@/modules/warehouse/batch-trace-policy";
export async function GET(request:NextRequest){
  try {const {user}=await authorizeGlobalRequest(request,"warehouse.stock.view");const response=successResponse(await readBatchTrace(user.id,parseBatchTraceQuery(request.nextUrl.searchParams)));response.headers.set("Cache-Control","private, no-store");return response;}
  catch(e){const response=e instanceof BatchTraceError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof PermissionDeniedError?errorResponse("دسترسی مجاز نیست.",403):errorResponse("دریافت گزارش انبار ناموفق بود.",500);response.headers.set("Cache-Control","private, no-store");return response;}
}
