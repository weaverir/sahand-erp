import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { parseDailyPerformanceQuery } from "@/modules/production/daily-performance-query";
import { readDailyPerformance } from "@/modules/production/daily-performance-service";
import { DailyTargetError } from "@/modules/production/daily-target-policy";
function privateResponse<T extends Response>(r:T){r.headers.set("Cache-Control","private, no-store");return r;}
export async function GET(request:NextRequest){
  try{const {user}=await authorizeGlobalRequest(request,"production.performance.view");return privateResponse(successResponse(await readDailyPerformance(user.id,parseDailyPerformanceQuery(request.nextUrl.searchParams))));}
  catch(e){return privateResponse(e instanceof DailyTargetError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت گزارش راندمان روزانه ناموفق بود."));}
}
