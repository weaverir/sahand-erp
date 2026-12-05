import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
import { ApsError } from '@/modules/production/aps-policy';
import { approveApsResources } from '@/modules/production/aps-resource-approval-service';
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,'production.work_order.create');const result=successResponse(await approveApsResources(user.id,await readPurchaseJson(request)),201);result.headers.set('Cache-Control','private, no-store');return result;}
  catch(e){const result=e instanceof ApsError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'ثبت منابع ناموفق بود. قبل از تکرار، تخصیص‌ها را بررسی کنید.');result.headers.set('Cache-Control','private, no-store');return result;}
}
