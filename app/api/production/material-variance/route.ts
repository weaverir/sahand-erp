import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { parseVarianceQuery,readVariance } from "@/modules/production/material-variance-service";
import { MaterialVarianceError } from "@/modules/production/material-variance-policy";
export async function GET(request:NextRequest){
  try{
    const {user}=await authorizeGlobalRequest(request,"production.work_order.view");
    const response=successResponse(await readVariance(user.id,parseVarianceQuery(request.nextUrl.searchParams)));
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(e){return e instanceof MaterialVarianceError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت گزارش مغایرت ناموفق بود.");}
}
