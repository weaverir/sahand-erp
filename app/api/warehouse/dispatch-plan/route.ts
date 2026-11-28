import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { PackingReadinessError } from '@/modules/warehouse/packing-readiness-policy';
import { PACKING_MANIFEST_VIEW } from '@/modules/warehouse/packing-manifest-policy';
import { parseDispatchQuery } from '@/modules/warehouse/dispatch-plan-policy';
import { readDispatchPlan } from '@/modules/warehouse/dispatch-plan-service';
function privateResponse<T extends Response>(r:T){r.headers.set('Cache-Control','private, no-store');return r;}
export async function GET(request:NextRequest){
 try{const {user}=await authorizeGlobalRequest(request,PACKING_MANIFEST_VIEW);const q=parseDispatchQuery(request.nextUrl.searchParams);return privateResponse(successResponse(await readDispatchPlan(user.id,q.order)));}
 catch(e){return privateResponse(e instanceof PackingReadinessError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'پیش‌بررسی حواله خروج ناموفق بود.'));}
}
