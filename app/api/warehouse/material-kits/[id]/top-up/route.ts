import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { topUpMaterialKit, MaterialKitError } from "@/modules/warehouse/material-kit-service";
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"warehouse.goods_receipt.create");
    await authorizeGlobalRequest(request,"production.work_order.view");
    await authorizeGlobalRequest(request,"warehouse.stock.view");
    const {id}=await context.params;
    if(!/^[a-zA-Z0-9_-]{5,128}$/.test(id))return errorResponse("شناسه کیت نامعتبر است.",400);
    const response=successResponse(await topUpMaterialKit(id,user.id));response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){if(error instanceof MaterialKitError)return errorResponse(error.message,error.statusCode);return authExceptionResponse(error,"تکمیل رزرو کیت ناموفق بود.");}
}
