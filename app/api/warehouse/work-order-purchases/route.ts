import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { PurchaseError,readPurchaseJson } from "@/modules/warehouse/purchase-request-policy";
import { parseWorkOrderPurchaseQuery } from "@/modules/warehouse/work-order-purchase-policy";
import { readWorkOrderPurchase,createWorkOrderPurchase } from "@/modules/warehouse/work-order-purchase-service";
function privateResponse<T extends Response>(response:T){response.headers.set("Cache-Control","private, no-store");return response;}
function failure(error:unknown){return privateResponse(error instanceof PurchaseError?errorResponse(error.message,error.statusCode):authExceptionResponse(error,"بررسی نیاز خرید دستور تولید ناموفق بود."));}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");return privateResponse(successResponse(await readWorkOrderPurchase(user.id,parseWorkOrderPurchaseQuery(request.nextUrl.searchParams))));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.work_order.view");return privateResponse(successResponse(await createWorkOrderPurchase(user.id,await readPurchaseJson(request))));}catch(e){return failure(e);}}
