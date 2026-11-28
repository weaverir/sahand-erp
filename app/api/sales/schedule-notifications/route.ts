import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from '@/modules/auth/auth.middleware';
import { AuthError } from '@/modules/auth/auth.service';
import { PermissionDeniedError } from '@/modules/permissions/access-control';
import { DeskError } from '@/modules/sales/order-policy';
import { parseScheduleNotificationQuery } from '@/modules/sales/schedule-notification-policy';
import { readRecentTimelineEventsWithReceipts,markScheduleNotificationRead } from '@/modules/sales/schedule-notification-service';
import { PurchaseError,readPurchaseJson } from '@/modules/warehouse/purchase-request-policy';
function response<T>(data:T){const r=successResponse(data);r.headers.set('Cache-Control','private, no-store');return r;}
function failure(e:unknown){const conflict=!!e&&typeof e==='object'&&'code' in e&&e.code==='P2034';const r=e instanceof DeskError||e instanceof AuthError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse('دسترسی مجاز نیست.',403):conflict?errorResponse('رخداد هم‌زمان تغییر کرد؛ دوباره تلاش کنید.',409):errorResponse('بررسی اعلان ناموفق بود.',500);r.headers.set('Cache-Control','private, no-store');return r;}
export async function GET(request:NextRequest){try{const q=parseScheduleNotificationQuery(request.nextUrl.searchParams);const {user}=await authorizeGlobalRequest(request,q.desk==='sales'?'sales.sales_order.view':'production.sales_review.view');const data=await readRecentTimelineEventsWithReceipts(user.id,q.desk);return response(q.summary?{unreadCount:data.unreadCount,checkedAt:data.checkedAt,invalidCount:data.invalidCount,hasMore:data.hasMore}:data);}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const q=parseScheduleNotificationQuery(request.nextUrl.searchParams);if(q.summary)throw new DeskError('پارامتر ثبت نامعتبر است.',400);const {user}=await authorizeGlobalRequest(request,q.desk==='sales'?'sales.sales_order.view':'production.sales_review.view');return response(await markScheduleNotificationRead(user.id,q.desk,await readPurchaseJson(request)));}catch(e){return failure(e);}}
