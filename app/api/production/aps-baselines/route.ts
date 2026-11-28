import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
import { ApsError } from '@/modules/production/aps-policy';
import { APS_APPROVE,parseBaselineDetailQuery } from '@/modules/production/aps-baseline-policy';
import { actApsBaseline,readApsBaselineDetail } from '@/modules/production/aps-baseline-service';
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,APS_APPROVE);const r=successResponse(await actApsBaseline(user.id,await readPurchaseJson(request)));r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const r=e instanceof ApsError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'ثبت تصمیم برنامه ناموفق بود. پیش از تکرار سوابق را بررسی کنید.');r.headers.set('Cache-Control','private, no-store');return r;}
}

export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const r=successResponse(await readApsBaselineDetail(user.id,parseBaselineDetailQuery(request.nextUrl.searchParams)));r.headers.set("Cache-Control","private, no-store");return r;}catch(e){const r=e instanceof ApsError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"دریافت برنامه مصوب ناموفق بود.");r.headers.set("Cache-Control","private, no-store");return r;}}
