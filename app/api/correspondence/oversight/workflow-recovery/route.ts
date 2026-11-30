import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";
import { getWorkflowRecovery, recoverWorkflow } from "@/modules/correspondence/service";
const headers={"Cache-Control":"private, no-store"};
function id(request:NextRequest){const p=request.nextUrl.searchParams,ids=p.getAll("id");if(ids.length!==1||[...p.keys()].some(k=>k!=="id")||!/^[A-Za-z0-9_-]{1,128}$/.test(ids[0]))throw Object.assign(Error("شناسه نامه نامعتبر است."),{statusCode:400});return ids[0];}
function fail(e:unknown){const status=e instanceof SyntaxError?400:e instanceof CorrespondencePolicyError?409:e instanceof Error&&"statusCode" in e&&typeof e.statusCode==="number"?e.statusCode:500;return NextResponse.json({error:status>=500?"عملیات رفع توقف ناموفق بود.":e instanceof Error?e.message:"درخواست نامعتبر است."},{status,headers});}
export async function GET(request:NextRequest){try{const user=await authenticateRequest(request);return NextResponse.json({data:await getWorkflowRecovery(user.id,id(request))},{headers});}catch(e){return fail(e);}}
export async function POST(request:NextRequest){try{assertSameOriginRequest(request);const user=await authenticateRequest(request);return NextResponse.json({data:await recoverWorkflow(user.id,id(request),await request.json())},{headers});}catch(e){return fail(e);}}
