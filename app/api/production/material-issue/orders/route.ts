import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { successResponse } from "@/libs/api-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
export async function GET(request:NextRequest){
  try {
    await authorizeGlobalRequest(request,"warehouse.stock.view");
    await authorizeGlobalRequest(request,"production.work_order.view");
    const orders=await prisma.workOrder.findMany({
      where:{status:{in:["RELEASED","IN_PROGRESS"]}},
      select:{id:true,orderNumber:true,status:true,plannedQuantity:true,productProfile:{select:{item:{select:{sku:true,name:true,baseUnit:true}}}}},
      orderBy:[{createdAt:"desc"},{id:"desc"}],take:100,
    });
    const response=successResponse({orders:orders.map(o=>({...o,plannedQuantity:o.plannedQuantity.toString()}))});
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){return authExceptionResponse(error,"فهرست دستورهای تولید آزادشده دریافت نشد.");}
}
