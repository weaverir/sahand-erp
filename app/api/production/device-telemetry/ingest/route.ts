import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { ingestTelemetry } from "@/modules/production/device-telemetry-service";
import { TelemetryError,parseBearer,readTelemetryJson } from "@/modules/production/device-telemetry-policy";
// Machine credentials only. No cookie authentication, no CORS, no industrial commands.
export async function POST(request:NextRequest){
  try{
    if(process.env.PRODUCTION_TELEMETRY_INGEST!=="enabled")throw new TelemetryError("دریافت داده دستگاه فعال نیست.",503);
    const auth=request.headers.get("authorization");parseBearer(auth);
    const result=await ingestTelemetry(auth,await readTelemetryJson(request));
    const r=successResponse(result);r.headers.set("Cache-Control","no-store");return r;
  }catch(e){const r=e instanceof TelemetryError?errorResponse(e.message,e.statusCode):errorResponse("دریافت داده ناموفق بود.",500);r.headers.set("Cache-Control","no-store");if(r.status===429)r.headers.set("Retry-After","5");return r;}
}
