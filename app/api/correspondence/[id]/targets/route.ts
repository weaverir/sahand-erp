import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { CorrespondenceError, listReferralTargets } from "@/modules/correspondence/service";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    return NextResponse.json({ data: await listReferralTargets(user.id, id) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof CorrespondenceError ? error.statusCode : error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : "دسترسی معتبر نیست." }, { status });
  }
}
