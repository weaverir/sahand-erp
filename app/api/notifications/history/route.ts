import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest, assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readPurchaseJson, PurchaseError } from '@/modules/warehouse/purchase-request-policy';
import { NotificationError } from '@/modules/notifications/policy';
import { parseHistoryQuery } from '@/modules/notifications/history-policy';
import { readNotificationHistory, markHistoryRead } from '@/modules/notifications/history-service';
const headers={'Cache-Control':'private, no-store, max-age=0'};
function failure(e:unknown){
  if(e instanceof NotificationError||e instanceof PurchaseError)return NextResponse.json({error:e.message},{status:e.statusCode,headers});
  if(e&&typeof e==='object'&&'code' in e&&e.code==='P2034')return NextResponse.json({error:'تداخل هم‌زمان؛ دوباره تلاش کنید.'},{status:409,headers});
  const response=authExceptionResponse(e,'دریافت تاریخچه اعلان ناموفق بود.');response.headers.set('Cache-Control',headers['Cache-Control']);return response;
}
export async function GET(request:NextRequest){
  try{const user=await authenticateRequest(request);const query=parseHistoryQuery(request.nextUrl.searchParams);return NextResponse.json({data:await readNotificationHistory(user.id,query)},{headers});}catch(e){return failure(e);}
}
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const user=await authenticateRequest(request);return NextResponse.json({data:await markHistoryRead(user.id,await readPurchaseJson(request))},{headers});}catch(e){return failure(e);}
}
