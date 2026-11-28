import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { actFinished,scanFinished } from "@/modules/production/finished-receipt-service";
import { FinishedReceiptError } from "@/modules/production/finished-receipt-policy";
function response<T>(data:T){const r=successResponse(data);r.headers.set("Cache-Control","private, no-store");return r;}
function failure(e:unknown){return e instanceof FinishedReceiptError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"عملیات تحویل محصول نهایی ناموفق بود.");}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const p=request.nextUrl.searchParams;if(p.size!==1||!p.has("code"))return errorResponse("فقط QR اصلی پک لازم است.",400);return response(await scanFinished(user.id,p.get("code")??""));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const body=await request.text();if(Buffer.byteLength(body,"utf8")>8000)throw new FinishedReceiptError("حجم درخواست بیش از حد مجاز است.",413);let value:unknown;try{value=JSON.parse(body);}catch{throw new FinishedReceiptError("JSON نامعتبر است.",400);}return response(await actFinished(user.id,value));}catch(e){return failure(e);}}
