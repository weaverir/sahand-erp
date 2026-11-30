import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { CorrespondenceError, listReferralTargets, listNestedReferralTargets } from "@/modules/correspondence/service";
import { CorrespondencePolicyError } from "@/modules/correspondence/policy";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await authenticateRequest(request);
    const { id } = await context.params;
    const parent = new URL(request.url).searchParams.get("parentReferralId");
    if (parent !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(parent)) return NextResponse.json({ error: "شناسه پاراف نامعتبر است." }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
    return NextResponse.json({ data: parent === null ? await listReferralTargets(user.id, id) : await listNestedReferralTargets(user.id, id, parent) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof CorrespondenceError ? error.statusCode : error instanceof CorrespondencePolicyError ? (error.code === "OPEN_REFERRALS" ? 409 : 400) : error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 500 ? "خطای داخلی سرور." : "دسترسی معتبر نیست." }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
}
