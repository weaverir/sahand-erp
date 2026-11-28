import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { checkPermission } from "@/modules/permissions/access-control";
import { parsePrepareKitInput } from "@/modules/warehouse/material-kit-policy";
import { prepareMaterialKit, listMaterialKits, MaterialKitError } from "@/modules/warehouse/material-kit-service";

export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request,"warehouse.stock.view");
    const filters=[...request.nextUrl.searchParams.entries()];
    if(filters.length>1||filters.some(([key,value])=>key!=="status"||value!=="WAITING_MATERIALS"))return errorResponse("فیلتر نامعتبر است.",400);
    const response=successResponse(await listMaterialKits(filters.length===1));
    response.headers.set("Cache-Control","private, no-store"); return response;
  } catch(error){ return authExceptionResponse(error,"دریافت بسته‌های مواد ناموفق بود."); }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"warehouse.goods_receipt.create"); // Temporary issue-preparation permission, not general stock read.
    await authorizeGlobalRequest(request,"production.work_order.view");
    const raw=await request.text();
    if(Buffer.byteLength(raw,"utf8")>4096)return errorResponse("حجم درخواست بیش از حد مجاز است.",413);
    let json:unknown;
    try{json=JSON.parse(raw) as unknown;}catch{return errorResponse("JSON معتبر نیست.",400);}
    let input;
    try{input=parsePrepareKitInput(json);}catch(error){return errorResponse(error instanceof Error?error.message:"ورودی نامعتبر است.",400);}
    // A designated receiver must actually have a production access grant; a QR never grants access.
    const receiverAccess=await checkPermission({userId:input.receiverUserId,permission:"production.work_order.view"});
    if(!receiverAccess.allowed)return errorResponse("تحویل‌گیرنده مجوز تولید ندارد.",409);
    const response=successResponse(await prepareMaterialKit(input,user.id),201);
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){
    if(error instanceof MaterialKitError)return errorResponse(error.message,error.statusCode);
    return authExceptionResponse(error,"آماده‌سازی کیت ناموفق بود.");
  }
}
