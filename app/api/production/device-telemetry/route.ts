import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest,RequestOriginError } from "@/modules/auth/auth.middleware";
import { AuthError } from "@/modules/auth/auth.service";
import { PermissionDeniedError } from "@/modules/permissions/access-control";
import { configureTelemetry,readDeviceTelemetry } from "@/modules/production/device-telemetry-service";
import { TelemetryError,readTelemetryJson } from "@/modules/production/device-telemetry-policy";
function response<T>(data:T){const r=successResponse(data);r.headers.set("Cache-Control","private, no-store");return r;}
function failure(e:unknown){const r=e instanceof TelemetryError||e instanceof AuthError?errorResponse(e.message,e.statusCode):e instanceof RequestOriginError||e instanceof PermissionDeniedError?errorResponse("دسترسی مجاز نیست.",403):errorResponse("عملیات اتصال ناموفق بود.",500);r.headers.set("Cache-Control","private, no-store");return r;}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");return response(await readDeviceTelemetry(user.id));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.work_order.view");return response(await configureTelemetry(user.id,await readTelemetryJson(request)));}catch(e){return failure(e);}}
