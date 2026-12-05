import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
import { ApsError } from '@/modules/production/aps-policy';
import { APS_APPROVE } from '@/modules/production/aps-baseline-policy';
import { approveApsDraft } from '@/modules/production/aps-draft-approval-service';
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,APS_APPROVE);const r=successResponse(await approveApsDraft(user.id,await readPurchaseJson(request)));r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const r=e instanceof ApsError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'تصویب گروهی ناموفق بود. پیش از تکرار، نسخه‌های مصوب را بررسی کنید.');r.headers.set('Cache-Control','private, no-store');return r;}
}
