import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { CorrespondenceError, listReturnOptions } from "@/modules/correspondence/service";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    return NextResponse.json({ data: await listReturnOptions(user.id, id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof CorrespondenceError ? error.statusCode : error instanceof CorrespondencePolicyError ? 409 : error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : error instanceof Error ? error.message : "دسترسی معتبر نیست." }, { status });
  }
}
