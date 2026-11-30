import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { listExecutableWorkflows } from "@/modules/correspondence/service";
import { workflowId } from "@/modules/correspondence/workflow-template-policy";
const headers={"Cache-Control":"private, no-store"};
export async function GET(request:NextRequest) {
  try {
    const user=await authenticateRequest(request);
    const query=request.nextUrl.searchParams;
    if([...query.keys()].length!==1||!query.has("assignmentId"))return NextResponse.json({error:"درخواست نامعتبر است."},{status:400,headers});
    return NextResponse.json({data:await listExecutableWorkflows(user.id,workflowId(query.get("assignmentId")))},{headers});
  } catch(error) {
    const status=error instanceof Error&&"statusCode" in error&&typeof error.statusCode==="number"?error.statusCode:500;
    return NextResponse.json({error:status>=500?"دریافت الگوها ناموفق بود.":error instanceof Error?error.message:"درخواست نامعتبر است."},{status,headers});
  }
}
