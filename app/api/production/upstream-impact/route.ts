import { NextRequest } from "next/server";
import { successResponse,errorResponse } from "@/libs/api-response";
import { authorizeGlobalRequest,assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { authExceptionResponse } from "@/modules/auth/api-error-response";
import { readPurchaseJson,PurchaseError } from "@/modules/warehouse/purchase-request-policy";
import { DailyTargetError } from "@/modules/production/daily-target-policy";
import { readUpstreamImpacts,writeUpstreamImpact } from "@/modules/production/upstream-impact-service";
const privateResponse=<T extends Response>(r:T)=>{r.headers.set("Cache-Control","private, no-store");return r;};
function failure(e:unknown){return privateResponse(e instanceof DailyTargetError||e instanceof PurchaseError?errorResponse(e.message,e.statusCode):authExceptionResponse(e,"عملیات اثر ضایعات ناموفق بود."));}
export async function GET(request:NextRequest){try{const {user}=await authorizeGlobalRequest(request,"production.performance.view");const p=request.nextUrl.searchParams;if([...p.keys()].some(k=>k!=="assignment"||p.getAll(k).length!==1)||!p.has("assignment"))throw new DailyTargetError("فیلتر نامعتبر است.",400);return privateResponse(successResponse(await readUpstreamImpacts(user.id,p.get("assignment")!)));}catch(e){return failure(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const {user}=await authorizeGlobalRequest(request,"production.performance.view");return privateResponse(successResponse(await writeUpstreamImpact(user.id,await readPurchaseJson(request))));}catch(e){return failure(e);}}
