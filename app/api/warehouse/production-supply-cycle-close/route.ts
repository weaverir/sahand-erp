import { NextRequest } from 'next/server';
import { successResponse,errorResponse } from '@/libs/api-response';
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from '@/modules/auth/auth.middleware';
import { AuthError } from '@/modules/auth/auth.service';
import { PermissionDeniedError } from '@/modules/permissions/access-control';
import { DeskError } from '@/modules/sales/order-policy';
import { PurchaseError,readPurchaseJson } from '@/modules/warehouse/purchase-request-policy';
import { OrderError } from "@/modules/warehouse/purchase-order-policy";
import { PurchaseReceiptError } from "@/modules/warehouse/purchase-receipt-policy";
import { closeSupplyPurchaseCycle } from '@/modules/warehouse/supply-purchase-cycle-service';
export async function POST(request:NextRequest){
  try{
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,'warehouse.purchase_request.approve');
    const r=successResponse(await closeSupplyPurchaseCycle(user.id,await readPurchaseJson(request)));
    r.headers.set('Cache-Control','private, no-store');return r;
  }catch(e){
    const r=e instanceof DeskError||e instanceof OrderError||e instanceof PurchaseReceiptError||e instanceof PurchaseError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse('دسترسی مجاز نیست.',403):errorResponse('خاتمه چرخه خرید ناموفق بود؛ پیش از تکرار، سوابق را بررسی کنید.',500);
    r.headers.set('Cache-Control','private, no-store');return r;
  }
}
