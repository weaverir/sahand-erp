import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { readAps } from "@/modules/production/aps-service";
import { ApsError,parseApsQuery } from "@/modules/production/aps-policy";
export async function GET(request:NextRequest){
  try{
    const {user}=await authorizeGlobalRequest(request,"production.work_order.view");
    const response=successResponse(await readAps(user.id,parseApsQuery(request.nextUrl.searchParams)));
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(e){return e instanceof ApsError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت پیش‌نمایش برنامه تولید ناموفق بود.");}
}
