import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { DeskError } from '@/modules/sales/order-policy';
import { authenticateCrm,parseCrmStatusQuery } from '@/modules/sales/crm-integration-policy';
import { receiveCrmOrder,readCrmOrder } from '@/modules/sales/crm-integration-service';
import { PurchaseError,readPurchaseJson } from '@/modules/warehouse/purchase-request-policy';
function actor(request:NextRequest){return authenticateCrm(request.headers,{enabled:process.env.CRM_INTEGRATION,tokenHash:process.env.CRM_TOKEN_SHA256,actorId:process.env.CRM_ACTOR_USER_ID});}
function response<T>(data:T,status=200){const r=successResponse(data,status);r.headers.set('Cache-Control','private, no-store');return r;}
function failure(e:unknown){const r=e instanceof DeskError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):errorResponse('CRM request failed.',500);r.headers.set('Cache-Control','private, no-store');return r;}
// Server-to-server only, no cookie auth or CORS. Deploy behind HTTPS and ingress rate limits.
export async function POST(request:NextRequest){try{const id=actor(request);if([...request.nextUrl.searchParams.keys()].length)throw new DeskError('Unexpected query.',400);const result=await receiveCrmOrder(id,await readPurchaseJson(request));return response(result,result.replayed?200:201);}catch(e){return failure(e);}}
export async function GET(request:NextRequest){try{const id=actor(request);return response(await readCrmOrder(id,parseCrmStatusQuery(request.nextUrl.searchParams)));}catch(e){return failure(e);}}
