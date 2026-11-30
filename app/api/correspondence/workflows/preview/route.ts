import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { previewPublishedWorkflow } from "@/modules/correspondence/workflow-preview-service";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:NextRequest) {
  try {
    assertSameOriginRequest(request);
    const user=await authenticateRequest(request);
    return NextResponse.json({data:await previewPublishedWorkflow(user.id,await request.json())},{headers});
  } catch(error) {
    const status=error instanceof SyntaxError?400:error instanceof CorrespondencePolicyError?409:error instanceof Error&&"statusCode" in error&&typeof error.statusCode==="number"?error.statusCode:500;
    return NextResponse.json({error:status>=500?"شبیه‌سازی ناموفق بود.":error instanceof Error?error.message:"درخواست نامعتبر است."},{status,headers});
  }
}
