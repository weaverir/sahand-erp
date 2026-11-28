import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { readCatalog } from "@/modules/sales/order-service";
import { DeskError,parseCatalogQuery } from "@/modules/sales/order-policy";
export async function GET(request:NextRequest){
  let r;
  try{const {user}=await authorizeGlobalRequest(request,'sales.sales_order.view');const q=parseCatalogQuery(request.nextUrl.searchParams);r=successResponse(await readCatalog(user.id,q.kind,q.q));}
  catch(e){r=e instanceof DeskError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof PermissionDeniedError?errorResponse('دسترسی مجاز نیست.',403):errorResponse('جست‌وجو ناموفق بود.',500);}
  r.headers.set('Cache-Control','private, no-store');return r;
}
