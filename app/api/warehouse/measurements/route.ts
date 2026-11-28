import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { getStockMeasurementOverview, requestStockMeasurement, StockMeasurementError } from "@/modules/warehouse/stock-measurement-service";
import { parseMeasurementDraft } from "@/modules/warehouse/stock-measurement-policy";

export async function GET(request:NextRequest){
  try{await authorizeGlobalRequest(request,"warehouse.stock.view");const response=successResponse(await getStockMeasurementOverview());response.headers.set("Cache-Control","private, no-store");return response;}
  catch(error){return authExceptionResponse(error,"دریافت سندهای اندازه‌گیری ناموفق بود.");}
}
export async function POST(request:NextRequest){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"warehouse.goods_receipt.create");
    const text=await request.text();if(Buffer.byteLength(text,"utf8")>4096)return errorResponse("حجم درخواست بیش از حد مجاز است.",413);
    let raw:unknown;try{raw=JSON.parse(text) as unknown;}catch{return errorResponse("JSON معتبر نیست.",400);}
    let data;try{data=parseMeasurementDraft(raw);}catch(error){return errorResponse(error instanceof Error?error.message:"ورودی نامعتبر است.",400);}
    const response=successResponse(await requestStockMeasurement(data,user.id),201);response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){if(error instanceof StockMeasurementError)return errorResponse(error.message,error.statusCode);return authExceptionResponse(error,"ثبت سند اندازه‌گیری ناموفق بود.");}
}
