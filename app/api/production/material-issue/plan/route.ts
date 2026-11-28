import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { errorResponse, successResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { planWorkOrderKits } from "@/modules/production/material-kit-plan";
/** Demand-only plan for an already released work order; does not allocate, create QR or post stock. */
export async function GET(request: NextRequest) {
  try {
    await authorizeGlobalRequest(request, "production.work_order.view");
    await authorizeGlobalRequest(request, "warehouse.stock.view");
    const id = request.nextUrl.searchParams.get("workOrderId") ?? "";
    if (!/^[a-zA-Z0-9_-]{5,128}$/.test(id)) return errorResponse("شناسه دستور ساخت معتبر نیست.",400);
    const workOrder=await prisma.workOrder.findUnique({
      where:{id},select:{id:true,orderNumber:true,plannedQuantity:true,status:true,
        bomVersion:{select:{status:true,lines:{orderBy:{sequence:'asc'},select:{componentItemId:true,quantity:true,wastePercentage:true,isOptional:true,componentItem:{select:{sku:true,name:true,baseUnit:true,isActive:true}}}}}},
      },
    });
    if(!workOrder)return errorResponse("دستور تولید پیدا نشد.",404);
    if(workOrder.bomVersion.lines.some(x=>x.isOptional || !x.componentItem.isActive)) return errorResponse("BOM دارای ماده اختیاری یا غیرفعال است؛ بدون تعیین تکلیف نمی‌توان کیت ساخت.",409);
    try {
      const plan=planWorkOrderKits({
        workOrderId:workOrder.id,orderNumber:workOrder.orderNumber,status:workOrder.status,
        bomStatus:workOrder.bomVersion.status,plannedQuantity:workOrder.plannedQuantity.toString(),
        materials:workOrder.bomVersion.lines.map(l=>({itemId:l.componentItemId,sku:l.componentItem.sku,name:l.componentItem.name,unit:l.componentItem.baseUnit,perFinishedUnit:l.quantity.toString(),wastePercentage:l.wastePercentage.toString()})),
      });
      const response=successResponse(plan);response.headers.set("Cache-Control","private, no-store");return response;
    } catch(error) {return errorResponse(error instanceof Error?error.message:"محاسبه کیت ممکن نیست.",409);}
  } catch(error) {return authExceptionResponse(error,"برنامه تحویل مواد ناموفق بود.");}
}
