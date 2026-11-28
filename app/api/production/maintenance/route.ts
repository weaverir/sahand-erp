import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { actMaintenance,readMaintenance } from "@/modules/production/maintenance-service";
import { MaintenanceError,parseMaintenanceQuery } from "@/modules/production/maintenance-policy";
function response<T>(data:T){const r=successResponse(data);r.headers.set("Cache-Control","private, no-store");return r;}
function failure(e:unknown){return e instanceof MaintenanceError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"عملیات تعمیرات ناموفق بود.");}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");return response(await readMaintenance(user.id,parseMaintenanceQuery(request.nextUrl.searchParams)));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const body=await request.text();if(Buffer.byteLength(body,"utf8")>8000)throw new MaintenanceError("حجم درخواست بیش از حد مجاز است.",413);let value:unknown;try{value=JSON.parse(body);}catch{throw new MaintenanceError("JSON نامعتبر است.",400);}return response(await actMaintenance(user.id,value));}catch(e){return failure(e);}}
