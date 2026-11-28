import { NextRequest } from "next/server";
import { prisma } from "@/libs/prisma";
import { successResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { checkPermission } from "@/modules/permissions/access-control";

export async function GET(request:NextRequest) {
  try{
    await authorizeGlobalRequest(request,"warehouse.stock.view");
    await authorizeGlobalRequest(request,"production.work_order.view");
    const [locations,users]=await Promise.all([
      prisma.stockLocation.findMany({where:{isActive:true,warehouse:{isActive:true}},select:{id:true,name:true,code:true,warehouse:{select:{name:true}}},orderBy:[{warehouseId:"asc"},{code:"asc"}],take:100}),
      prisma.user.findMany({where:{isActive:true,accessLevel:"ERP",employeeAssignments:{some:{status:"ACTIVE"}}},select:{id:true,fullName:true,username:true},orderBy:{fullName:"asc"},take:150}),
    ]);
    const permitted=await Promise.all(users.map(async user=>({user,access:await checkPermission({userId:user.id,permission:"production.work_order.view"})})));
    const response=successResponse({locations,receivers:permitted.filter(row=>row.access.allowed).map(row=>row.user)});
    response.headers.set("Cache-Control","private, no-store");return response;
  }catch(error){return authExceptionResponse(error,"فهرست مسئولان و محل‌های انبار قابل دریافت نیست.");}
}
