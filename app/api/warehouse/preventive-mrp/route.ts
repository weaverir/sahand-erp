import {NextRequest} from 'next/server';
import {successResponse,errorResponse} from '@/libs/api-response';
import {authorizeGlobalRequest,assertSameOriginRequest} from '@/modules/auth/auth.middleware';
import {authExceptionResponse} from '@/modules/auth/api-error-response';
import {PurchaseError,readPurchaseJson} from '@/modules/warehouse/purchase-request-policy';
import {PreventiveMrpError} from '@/modules/warehouse/preventive-mrp-config';
import {savePreventiveProfile} from '@/modules/warehouse/preventive-mrp-service';
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,'warehouse.purchase_request.view');const r=successResponse(await savePreventiveProfile(user.id,await readPurchaseJson(request)));r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const conflict=!!e&&typeof e==='object'&&'code' in e&&e.code==='P2034';const r=conflict?errorResponse('تغییر هم‌زمان؛ صفحه را تازه کنید.',409):e instanceof PurchaseError||e instanceof PreventiveMrpError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'ثبت سیاست تأمین ناموفق بود.');r.headers.set('Cache-Control','private, no-store');return r;}
}
