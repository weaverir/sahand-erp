import {NextRequest,NextResponse} from 'next/server';
import {authenticateRequest,assertSameOriginRequest} from '@/modules/auth/auth.middleware';
import {authExceptionResponse} from '@/modules/auth/api-error-response';
import {readPurchaseJson,PurchaseError} from '@/modules/warehouse/purchase-request-policy';
import {readNotifications,markNotificationRead} from '@/modules/notifications/service';
import {NotificationError} from '@/modules/notifications/policy';
const headers={'Cache-Control':'private, no-store, max-age=0'};
function failure(e:unknown){
  if(e instanceof NotificationError||e instanceof PurchaseError)return NextResponse.json({error:e.message},{status:e.statusCode,headers});
  if(e&&typeof e==='object'&&'code' in e&&e.code==='P2034')return NextResponse.json({error:'اعلان هم‌زمان تغییر کرد؛ دوباره تلاش کنید.'},{status:409,headers});
  const r=authExceptionResponse(e,'دریافت اعلان ناموفق بود.');r.headers.set('Cache-Control',headers['Cache-Control']);return r;
}
export async function GET(request:NextRequest){try{const user=await authenticateRequest(request);return NextResponse.json({data:await readNotifications(user.id)},{headers});}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const user=await authenticateRequest(request);return NextResponse.json({data:await markNotificationRead(user.id,await readPurchaseJson(request))},{headers});}catch(e){return failure(e);}}
