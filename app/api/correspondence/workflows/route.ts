import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { WorkflowTemplateError, parseWorkflowCommand, workflowId } from "@/modules/correspondence/workflow-template-policy";
import { listWorkflowTemplates, writeWorkflowTemplate } from "@/modules/correspondence/workflow-template-service";
const headers = { "Cache-Control": "private, no-store" };
function fail(error: unknown) {
  if (error instanceof SyntaxError) return NextResponse.json({ error: "ورودی JSON نامعتبر است." }, { status: 400, headers });
  if (error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "P2002")) return NextResponse.json({ error: "الگو هم‌زمان تغییر کرده است؛ دوباره دریافت کنید." }, { status: 409, headers });
  if (error instanceof Error && "statusCode" in error && typeof error.statusCode === "number") return NextResponse.json({ error: error.statusCode >= 500 ? "خطای داخلی." : error.message }, { status: error.statusCode, headers });
  console.error("[WORKFLOW_TEMPLATES]", error);
  return NextResponse.json({ error: "خطای داخلی در مدیریت الگو." }, { status: 500, headers });
}
export async function GET(request: NextRequest) {
  try {
    const user = await authenticateRequest(request);
    const query = request.nextUrl.searchParams;
    if ([...query.keys()].some(k => k !== "id") || query.getAll("id").length > 1) throw new WorkflowTemplateError("پارامتر نامعتبر است.");
    const id = query.has("id") ? workflowId(query.get("id")) : undefined;
    return NextResponse.json({ data: await listWorkflowTemplates(user.id, id) }, { headers });
  } catch (error) { return fail(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOriginRequest(request);
    const user = await authenticateRequest(request);
    const command = parseWorkflowCommand(await request.json());
    return NextResponse.json({ data: await writeWorkflowTemplate(user.id, command) }, { status: command.kind === "CREATE" ? 201 : 200, headers });
  } catch (error) { return fail(error); }
}
