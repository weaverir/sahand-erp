import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getWarehouseReturnOverview,ProductionMaterialReturnError } from "@/modules/production/material-return-service";
export async function GET(request:NextRequest){
  try {
    await authorizeGlobalRequest(request,"warehouse.stock.view");const p=new URL(request.url).searchParams;
    if([...p.keys()].some(k=>!["page","qr"].includes(k))||p.getAll("page").length>1||p.getAll("qr").length>1)return errorResponse("فیلتر نامعتبر است.",400);
    const raw=p.get("page")??"1";if(!/^[1-9][0-9]{0,2}$/.test(raw))return errorResponse("شماره صفحه نامعتبر است.",400);
    const result=successResponse(await getWarehouseReturnOverview(Number(raw),p.get("qr")??undefined));result.headers.set("Cache-Control","private, no-store");return result;
  }catch(e){return e instanceof ProductionMaterialReturnError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت سندهای برگشت ناموفق بود.");}
}
