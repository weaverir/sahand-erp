import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { PackingReadinessError } from '@/modules/warehouse/packing-readiness-policy';
import { PACKING_REVERSE } from '@/modules/warehouse/packing-material-policy';
import { reversePackingManifest } from '@/modules/warehouse/packing-material-service';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
export async function POST(request:NextRequest){
 let response:Response;
 try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,PACKING_REVERSE);response=successResponse(await reversePackingManifest(user.id,await readPurchaseJson(request)));}
 catch(e){response=e instanceof PackingReadinessError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'عملیات تکمیل بسته‌بندی ناموفق بود.');}
 response.headers.set('Cache-Control','private, no-store');return response;
}
