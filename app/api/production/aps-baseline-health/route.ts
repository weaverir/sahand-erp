import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { ApsError } from '@/modules/production/aps-policy';
import { parseBaselineDetailQuery } from '@/modules/production/aps-baseline-policy';
import { readApsHealth } from '@/modules/production/aps-health-service';
export async function GET(request:NextRequest){
  try{const {user}=await authorizeGlobalRequest(request,'production.work_order.view');const r=successResponse(await readApsHealth(user.id,parseBaselineDetailQuery(request.nextUrl.searchParams)));r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const r=e instanceof ApsError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'بررسی اعتبار جاری ناموفق بود.');r.headers.set('Cache-Control','private, no-store');return r;}
}
