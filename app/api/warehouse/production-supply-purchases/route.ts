import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from '@/modules/auth/auth.middleware';
import { AuthError } from '@/modules/auth/auth.service';
import { PermissionDeniedError } from '@/modules/permissions/access-control';
import { DeskError } from '@/modules/sales/order-policy';
import { PurchaseError,readPurchaseJson } from '@/modules/warehouse/purchase-request-policy';
import { createSupplyPurchase } from '@/modules/warehouse/production-supply-purchase-service';
export async function POST(request:NextRequest){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,'warehouse.purchase_request.create');
    const r=successResponse(await createSupplyPurchase(user.id,await readPurchaseJson(request)));
    r.headers.set('Cache-Control','private, no-store');return r;
  }catch(e){
    const r=e instanceof DeskError||e instanceof PurchaseError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse('دسترسی مجاز نیست.',403):errorResponse('ثبت درخواست خرید ناموفق بود؛ پیش از تکرار، سوابق را بررسی کنید.',500);
    r.headers.set('Cache-Control','private, no-store');return r;
  }
}
