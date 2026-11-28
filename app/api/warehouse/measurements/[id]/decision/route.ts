import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest,authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { parseMeasurementDecision,STOCK_MEASUREMENT_ID } from "@/modules/warehouse/stock-measurement-policy";
import { decideStockMeasurement,StockMeasurementError } from "@/modules/warehouse/stock-measurement-service";

export async function POST(request:NextRequest,context:{params:Promise<{id:string}>}){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"warehouse.goods_receipt.approve");
    const {id}=await context.params;if(!STOCK_MEASUREMENT_ID.test(id))return errorResponse("شناسه سند معتبر نیست.",400);
    const text=await request.text();if(Buffer.byteLength(text,"utf8")>2048)return errorResponse("حجم درخواست بیش از حد مجاز است.",413);
    let raw:unknown;try{raw=JSON.parse(text) as unknown;}catch{return errorResponse("JSON معتبر نیست.",400);}
    let data;try{data=parseMeasurementDecision(raw);}catch(error){return errorResponse(error instanceof Error?error.message:"درخواست نامعتبر است.",400);}
    const response=successResponse(await decideStockMeasurement(id,data,user.id));response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){if(error instanceof StockMeasurementError)return errorResponse(error.message,error.statusCode);return authExceptionResponse(error,"تعیین تکلیف اندازه‌گیری ناموفق بود.");}
}
