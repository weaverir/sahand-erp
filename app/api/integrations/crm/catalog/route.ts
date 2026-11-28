import { NextRequest } from 'next/server';
import { successResponse, errorResponse } from '@/libs/api-response';
import { DeskError } from '@/modules/sales/order-policy';
import { authenticateCrm } from '@/modules/sales/crm-integration-policy';
import { requireCatalogEnabled, parseCrmCatalogQuery } from '@/modules/sales/crm-catalog-policy';
import { readCrmCatalog } from '@/modules/sales/crm-catalog-service';

export async function GET(request: NextRequest) {
  try {
    const actor = authenticateCrm(request.headers, { enabled: process.env.CRM_INTEGRATION, tokenHash: process.env.CRM_TOKEN_SHA256, actorId: process.env.CRM_ACTOR_USER_ID });
    requireCatalogEnabled(process.env.CRM_CATALOG);
    const result = await readCrmCatalog(actor, parseCrmCatalogQuery(request.nextUrl.searchParams));
    const response = successResponse(result);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (error) {
    const response = error instanceof DeskError ? errorResponse(error.message, error.statusCode) : errorResponse('CRM catalog request failed.', 500);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
}
