import { NextRequest, NextResponse } from "next/server";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";
import { inspectWorkflowHealth } from "@/modules/correspondence/service";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: NextRequest) {
  try {
    const { permission } = await authorizeGlobalRequest(request, "correspondence.oversight.view");
    if (permission.isSystemAdmin) return NextResponse.json({ error: "دسترسی نظارتی مستقل لازم است." }, { status: 403, headers });
    const params = request.nextUrl.searchParams;
    const ids = params.getAll("id");
    if (ids.length !== 1 || [...params.keys()].some(key => key !== "id") || !/^[A-Za-z0-9_-]{1,128}$/.test(ids[0])) return NextResponse.json({ error: "شناسه نامه نامعتبر است." }, { status: 400, headers });
    return NextResponse.json({ data: await inspectWorkflowHealth(ids[0]) }, { headers });
  } catch (error) {
    const status = error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    return NextResponse.json({ error: status === 404 ? "نامه یافت نشد." : status >= 500 ? "بررسی گردش ناموفق بود." : "دسترسی ندارید." }, { status, headers });
  }
}
