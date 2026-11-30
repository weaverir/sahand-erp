import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { CorrespondenceError, listDirectSendTargets } from "@/modules/correspondence/service";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";

export async function GET(request: NextRequest, context: { params: Promise<{ assignmentId: string }> }) {
  try {
    const user = await authenticateRequest(request);
    const { assignmentId } = await context.params;
    const rows = await listDirectSendTargets(user.id, assignmentId);
    return NextResponse.json({ data: rows.map(row => ({ id: row.id, responsibilityTitle: row.responsibilityTitle, organizationUnit: row.organizationUnit, user: row.user })) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof CorrespondenceError ? error.statusCode : error instanceof CorrespondencePolicyError ? 409 : error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : error instanceof Error ? error.message : "دسترسی معتبر نیست." }, { status });
  }
}
