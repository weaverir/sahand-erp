import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getProductionReturnOverview, requestMaterialReturn, ProductionMaterialReturnError } from "@/modules/production/material-return-service";

const failure = (e:unknown) => e instanceof ProductionMaterialReturnError ? errorResponse(e.message,e.statusCode) : authExceptionResponse(e,"خطا در مدیریت برگشت تولید.");
function readPage(request: NextRequest) {
  const p=new URL(request.url).searchParams;
  if([...p.keys()].some(k=>k!=="page")||p.getAll("page").length>1)throw new ProductionMaterialReturnError("فیلتر نامعتبر است.",400);
  const raw=p.get("page")??"1";
  if(!/^[1-9][0-9]{0,2}$/.test(raw))throw new ProductionMaterialReturnError("شماره صفحه نامعتبر است.",400);
  return Number(raw);
}
export async function GET(request:NextRequest){
  try {const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const response=successResponse(await getProductionReturnOverview(user.id,readPage(request)));response.headers.set("Cache-Control","private, no-store");return response;}
  catch(e){return failure(e);}
}
export async function POST(request:NextRequest){
  try {assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.work_order.approve");
    const body=await request.text();if(Buffer.byteLength(body,"utf8")>16000)return errorResponse("درخواست بیش از حد مجاز است.",413);
    let raw:unknown;try{raw=JSON.parse(body) as unknown;}catch{return errorResponse("JSON درخواست معتبر نیست.",400);}
    const response=successResponse(await requestMaterialReturn(raw,user.id),201);response.headers.set("Cache-Control","private, no-store");return response;
  }catch(e){return failure(e);}
}
