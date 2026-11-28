import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeRequest } from "@/modules/auth/auth.middleware";
import { findScannedKit, MaterialKitError } from "@/modules/warehouse/material-kit-service";
import { KIT_CODE_PATTERN } from "@/modules/warehouse/material-kit-policy";
export async function GET(request:NextRequest){
  try{
    const {user}=await authorizeRequest(request,"production.work_order.view");
    const code=request.nextUrl.searchParams.get("code")??"";
    if(!KIT_CODE_PATTERN.test(code))return errorResponse("کد QR معتبر نیست.",400);
    const response=successResponse(await findScannedKit(code,user.id));response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){if(error instanceof MaterialKitError)return errorResponse(error.message,error.statusCode);return authExceptionResponse(error,"اطلاعات کیت قابل دریافت نیست.");}
}
