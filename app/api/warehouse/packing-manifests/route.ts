import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { PackingReadinessError,parsePackingQuery } from '@/modules/warehouse/packing-readiness-policy';
import { PACKING_MANIFEST_VIEW,PACKING_MANIFEST_MANAGE } from '@/modules/warehouse/packing-manifest-policy';
import { readPackingManifest,writePackingManifest } from '@/modules/warehouse/packing-manifest-service';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
const privateResponse=<T extends Response>(r:T)=>{r.headers.set('Cache-Control','private, no-store');return r;};
const failure=(e:unknown)=>privateResponse(e instanceof PackingReadinessError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'عملیات پیش‌نویس بسته‌بندی ناموفق بود.'));
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,PACKING_MANIFEST_VIEW);const {order}=parsePackingQuery(request.nextUrl.searchParams);if(!order)throw new PackingReadinessError('شماره سفارش لازم است.',400);return privateResponse(successResponse(await readPackingManifest(user.id,order)));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,PACKING_MANIFEST_MANAGE);return privateResponse(successResponse(await writePackingManifest(user.id,await readPurchaseJson(request))));}catch(e){return failure(e);}}
