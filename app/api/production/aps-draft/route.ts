import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest } from '@/modules/auth/auth.middleware';
import { authExceptionResponse } from '@/modules/auth/api-error-response';
import { readPurchaseJson,PurchaseError } from '@/modules/warehouse/purchase-request-policy';
import { APS_VIEW,ApsError } from '@/modules/production/aps-policy';
import { parseDraftRequest } from '@/modules/production/aps-draft-policy';
import { draftReviewToken } from '@/modules/production/aps-draft-approval-service';
import { readApsDraft } from '@/modules/production/aps-service';
// POST avoids putting lock details in URLs; this endpoint never writes.
export async function POST(request:NextRequest){
  try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,APS_VIEW);const parsed=parseDraftRequest(await readPurchaseJson(request));const draft=await readApsDraft(user.id,parsed.query,parsed.priority,parsed.locks);const r=successResponse({...draft,reviewToken:draftReviewToken(draft,parsed)});r.headers.set('Cache-Control','private, no-store');return r;}
  catch(e){const r=e instanceof ApsError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,'محاسبه پیش‌نمایش دستی ناموفق بود.');r.headers.set('Cache-Control','private, no-store');return r;}
}
