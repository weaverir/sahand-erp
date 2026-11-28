import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest, assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { readPurchaseJson, PurchaseError } from "@/modules/warehouse/purchase-request-policy";
import { DailyTargetError, TARGET_MANAGE, TARGET_VIEW, parseTargetDay } from "@/modules/production/daily-target-policy";
import { readDailyTargets, setDailyTarget } from "@/modules/production/daily-target-service";
function privateResponse<T extends Response>(r: T) { r.headers.set("Cache-Control", "private, no-store"); return r; }
function failure(e: unknown) { return privateResponse(e instanceof DailyTargetError || e instanceof PurchaseError ? errorResponse(e.message,e.statusCode) : authExceptionResponse(e,"عملیات هدف روزانه ناموفق بود. پیش از تکرار، سوابق را بررسی کنید.")); }
export async function GET(request: NextRequest) {
  try { const {user}=await authorizeGlobalRequest(request,TARGET_VIEW); const r=successResponse(await readDailyTargets(user.id,parseTargetDay(request.nextUrl.searchParams))); r.headers.set("Cache-Control","private, no-store"); return r; }
  catch(e) { return failure(e); }
}
export async function POST(request: NextRequest) {
  try { assertSameOriginRequest(request); const {user}=await authorizeGlobalRequest(request,TARGET_MANAGE); const r=successResponse(await setDailyTarget(user.id,await readPurchaseJson(request)),201); r.headers.set("Cache-Control","private, no-store"); return r; }
  catch(e) { return failure(e); }
}
