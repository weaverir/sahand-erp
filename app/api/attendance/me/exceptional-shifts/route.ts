import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { authenticateRequest } from "@/modules/auth/auth.middleware";
import { readPersonalExceptionalShifts } from "@/modules/attendance/personal-exceptional-shifts";

const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: NextRequest) {
  let actor: Awaited<ReturnType<typeof authenticateRequest>>;
  try { actor = await authenticateRequest(request); }
  catch { return NextResponse.json({ error: "ابتدا وارد حساب شوید." }, { status: 401, headers }); }
  if ([...request.nextUrl.searchParams.keys()].length) {
    return NextResponse.json({ error: "پارامتر نامعتبر است." }, { status: 400, headers });
  }
  try {
    const data = await prisma.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { id: actor.id, isActive: true, accessLevel: "ERP" }, select: { id: true } });
      if (!user) return null;
      return readPersonalExceptionalShifts(tx, user.id, new Date());
    }, { isolationLevel: "RepeatableRead" });
    if (!data) return NextResponse.json({ error: "حساب فعال ERP لازم است." }, { status: 403, headers });
    return NextResponse.json(data, { headers });
  } catch (error) {
    console.error("personal exceptional shifts", error);
    return NextResponse.json({ error: "دریافت برنامه شیفت ممکن نشد." }, { status: 500, headers });
  }
}
