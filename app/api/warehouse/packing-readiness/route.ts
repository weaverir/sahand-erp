import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { PackingReadinessError,parsePackingQuery } from '@/modules/warehouse/packing-readiness-policy';
import { readPackingReadiness } from '@/modules/warehouse/packing-readiness-service';
function privateResponse<T extends Response>(r:T){r.headers.set('Cache-Control','private, no-store');return r;}
export async function GET(request:NextRequest){
 try{const {user}=await authorizeGlobalRequest(request,'warehouse.stock.view');return privateResponse(successResponse(await readPackingReadiness(user.id,parsePackingQuery(request.nextUrl.searchParams))));}
 catch(e){return privateResponse(e instanceof PackingReadinessError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'دریافت پیش‌بررسی بسته‌بندی ناموفق بود.'));}
}
