import {NextRequest} from 'next/server';
import {errorResponse} from '@/libs/api-response';
import {authorizeGlobalRequest,assertSameOriginRequest} from '@/modules/auth/auth.middleware';
import {authExceptionResponse} from '@/modules/auth/api-error-response';
/** V1 manual ETA entry retired. Historical audit evidence remains readable. */
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);await authorizeGlobalRequest(request,'warehouse.purchase_request.view');const r=errorResponse('ثبت تاریخ دستی نسخه قدیم متوقف شده است؛ سیاست مقدار و مدت تأمین را در مرکز تأمین پیشگیرانه تعریف کنید.',410);r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const r=authExceptionResponse(e,'عملیات ناموفق بود.');r.headers.set('Cache-Control','private, no-store');return r;}
}
