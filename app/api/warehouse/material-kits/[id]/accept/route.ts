import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeRequest } from "@/modules/auth/auth.middleware";
import { acceptMaterialKit, MaterialKitError } from "@/modules/warehouse/material-kit-service";
export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeRequest(request,"production.work_order.view");
    const {id}=await context.params;
    if(!/^[a-zA-Z0-9_-]{5,128}$/.test(id))return errorResponse("شناسه کیت نامعتبر است.",400);
    const raw=await request.text();
    if(Buffer.byteLength(raw,"utf8")>256)return errorResponse("درخواست بزرگ است.",413);
    let json:unknown;
    try{json=JSON.parse(raw) as unknown;}catch{return errorResponse("JSON معتبر نیست.",400);}
    if(!json||typeof json!=="object"||Array.isArray(json)||Object.keys(json).length!==1||typeof (json as {qrCode?:unknown}).qrCode!=="string")return errorResponse("کد QR لازم است.",400);
    const response=successResponse(await acceptMaterialKit(id,(json as {qrCode:string}).qrCode,user.id));response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){if(error instanceof MaterialKitError)return errorResponse(error.message,error.statusCode);return authExceptionResponse(error,"تأیید دریافت ممکن نشد.");}
}
