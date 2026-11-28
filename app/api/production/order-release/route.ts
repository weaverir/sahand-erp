import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from '@/modules/auth/auth.middleware';
import { AuthError } from '@/modules/auth/auth.service';
import { PermissionDeniedError } from '@/modules/permissions/access-control';
import { PurchaseError,readPurchaseJson } from '@/modules/warehouse/purchase-request-policy';
import { DeskError } from '@/modules/sales/order-policy';
import { parseReleaseQuery,RELEASE_GRANT } from '@/modules/sales/production-release-policy';
import { readProductionRelease,approveProductionRelease } from '@/modules/sales/production-release-service';
function response<T>(data:T){const r=successResponse(data);r.headers.set('Cache-Control','private, no-store');return r;}
function failure(e:unknown){const r=e instanceof DeskError||e instanceof AuthError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse('دسترسی مجاز نیست.',403):errorResponse('بررسی یا تأیید تولید ناموفق بود.',500);r.headers.set('Cache-Control','private, no-store');return r;}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,'production.sales_review.view');return response(await readProductionRelease(user.id,parseReleaseQuery(request.nextUrl.searchParams)));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,RELEASE_GRANT);return response(await approveProductionRelease(user.id,await readPurchaseJson(request)));}catch(e){return failure(e);}}
