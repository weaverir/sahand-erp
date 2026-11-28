import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { parsePerformanceQuery,readPerformance } from "@/modules/production/operator-performance-service";
import { PerformanceError } from "@/modules/production/operator-performance-policy";
export async function GET(request:NextRequest){
  try{
    const {user}=await authorizeGlobalRequest(request,"production.work_order.view");
    const response=successResponse(await readPerformance(user.id,parsePerformanceQuery(request.nextUrl.searchParams)));
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(e){return e instanceof PerformanceError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت گزارش عملکرد ناموفق بود.");}
}
