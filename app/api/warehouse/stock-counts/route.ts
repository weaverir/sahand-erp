import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { actStockCount,readStockCounts } from "@/modules/warehouse/stock-count-service";
import { CountError,parseCountQuery } from "@/modules/warehouse/stock-count-policy";
import { PurchaseError,readPurchaseJson } from "@/modules/warehouse/purchase-request-policy";
function response<T>(data:T){const r=successResponse(data);r.headers.set("Cache-Control","private, no-store");return r;}
function failure(e:unknown){const r=e instanceof CountError||e instanceof PurchaseError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse("دسترسی مجاز نیست.",403):errorResponse("عملیات شمارش ناموفق بود.",500);r.headers.set("Cache-Control","private, no-store");return r;}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"warehouse.stock_count.view");return response(await readStockCounts(user.id,parseCountQuery(request.nextUrl.searchParams)));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"warehouse.stock_count.view");return response(await actStockCount(user.id,await readPurchaseJson(request)));}catch(e){return failure(e);}}
