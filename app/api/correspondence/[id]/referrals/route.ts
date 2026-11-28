import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { CorrespondenceError, actOnParallelReferrals } from "@/modules/correspondence/service";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOriginRequest(request);
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const raw: unknown = await request.json();
    return NextResponse.json({ data: await actOnParallelReferrals(user.id, id, raw) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof CorrespondenceError ? error.statusCode : error instanceof CorrespondencePolicyError ? (["STALE_VERSION", "OPEN_REFERRALS"].includes(error.code) ? 409 : 400) : error instanceof SyntaxError ? 400 : error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status === 500) console.error("[CORRESPONDENCE_PARALLEL]", error);
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : error instanceof Error ? error.message : "خطا" }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
