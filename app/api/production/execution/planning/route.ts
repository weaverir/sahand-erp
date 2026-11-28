import { NextRequest } from "next/server";
import { successResponse, errorResponse } from "@/libs/api-response";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { assertSameOriginRequest, authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { allocateManaged, AssignmentPlanningError, configureAssignment, previewAssignments } from "@/modules/production/assignment-planning-service";
function failure(e:unknown) {
  if(e instanceof AssignmentPlanningError) return errorResponse(e.message,e.statusCode);
  return authExceptionResponse(e,"مدیریت تخصیص تولید ناموفق بود.");
}
function response<T>(data:T,status=200) { const r=successResponse(data,status);r.headers.set("Cache-Control","private, no-store");return r; }
export async function GET(request:NextRequest) {
  try {
    await authorizeGlobalRequest(request,"production.work_order.view");
    const params=request.nextUrl.searchParams;
    if(params.size!==3||["sessionId","machineId","routingStepId"].some(k=>params.getAll(k).length!==1)) return errorResponse("فیلتر نامعتبر است.",400);
    return response(await previewAssignments(Object.fromEntries(params)));
  } catch(e){return failure(e);}
}
export async function POST(request:NextRequest) {
  try {
    assertSameOriginRequest(request);
    // Authenticate before reading/parsing the payload; each action has its own global permission.
    const {user}=await authorizeGlobalRequest(request,"production.work_order.create");
    const body=await request.text();
    if(Buffer.byteLength(body,"utf8")>4096) return errorResponse("حجم درخواست زیاد است.",413);
    let raw:unknown;try{raw=JSON.parse(body) as unknown;}catch{return errorResponse("JSON نامعتبر است.",400);}
    return response(await allocateManaged(raw,user.id),201);
  } catch(e){return failure(e);}
}
export async function PATCH(request:NextRequest) {
  try {
    assertSameOriginRequest(request);
    const {user}=await authorizeGlobalRequest(request,"production.work_order.approve");
    const body=await request.text();
    if(Buffer.byteLength(body,"utf8")>4096) return errorResponse("حجم درخواست زیاد است.",413);
    let raw:unknown;try{raw=JSON.parse(body) as unknown;}catch{return errorResponse("JSON نامعتبر است.",400);}
    return response(await configureAssignment(raw,user.id));
  } catch(e){return failure(e);}
}
