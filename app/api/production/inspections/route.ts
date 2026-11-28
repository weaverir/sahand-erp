import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { createQualityPlan,getQualityPlans,getQualityHistory,recordQuality,scanQuality } from "@/modules/production/quality-inspection-service";
import { ProductionQcError } from "@/modules/production/quality-inspection-policy";
function response<T>(data:T,status=200){const r=successResponse(data,status);r.headers.set("Cache-Control","private, no-store");return r;}
function failure(e:unknown){return e instanceof ProductionQcError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"عملیات کنترل کیفیت ناموفق بود.");}
async function body(request:NextRequest){const raw=await request.text();if(Buffer.byteLength(raw,"utf8")>12000)throw new ProductionQcError("حجم درخواست زیاد است.",413);try{return JSON.parse(raw) as unknown;}catch{throw new ProductionQcError("JSON نامعتبر است.",400);}}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.work_order.view");const p=request.nextUrl.searchParams;if(p.size===0)return response(await getQualityPlans(user.id));if(p.size===1&&p.has("history"))return response(await getQualityHistory(p.get("history")??"",user.id));if(p.size!==1||!p.has("code"))return errorResponse("فیلتر نامعتبر است.",400);return response(await scanQuality(p.get("code")??"",user.id));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.quality.approve");return response(await recordQuality(await body(request),user.id),201);}catch(e){return failure(e);}}
export async function PUT(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.quality.plan.approve");return response(await createQualityPlan(await body(request),user.id),201);}catch(e){return failure(e);}}
