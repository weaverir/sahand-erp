import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { decideMaterialReturn,ProductionMaterialReturnError } from "@/modules/production/material-return-service";
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"warehouse.goods_receipt.approve");
    const body=await request.text();if(Buffer.byteLength(body,"utf8")>16000)return errorResponse("درخواست بیش از حد مجاز است.",413);
    let raw:unknown;try{raw=JSON.parse(body) as unknown;}catch{return errorResponse("JSON نامعتبر است.",400);}
    const {id}=await params;
    const response=successResponse(await decideMaterialReturn(id,raw,user.id));response.headers.set("Cache-Control","private, no-store");return response;
  }catch(e){return e instanceof ProductionMaterialReturnError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"تعیین تکلیف برگشت ناموفق بود.");}
}
