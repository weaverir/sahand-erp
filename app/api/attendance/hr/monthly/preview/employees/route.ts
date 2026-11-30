import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { authorizeGlobalRequest } from "@/modules/auth/auth.middleware";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

/** Minimal directory for diagnostics, including former employees for historical review. */
export async function GET(request: NextRequest) {
  try { await authorizeGlobalRequest(request, "attendance.attendance.view"); }
  catch { return fail("مجوز مشاهده گزارش حضور و غیاب را ندارید.", 403); }
  const params = request.nextUrl.searchParams;
  const rawPage = params.get("page") ?? "1";
  const search = (params.get("search") ?? "").trim();
  if ([...params.keys()].some(key => key !== "page" && key !== "search") ||
      params.getAll("page").length > 1 || params.getAll("search").length > 1 ||
      !/^[1-9]\d{0,3}$/.test(rawPage) || search.length > 100) return fail("جست‌وجو یا شماره صفحه نامعتبر است.", 400);
  const page = Number(rawPage), pageSize = 20;
  const where = search ? { OR: [
    { user: { fullName: { contains: search, mode: "insensitive" as const } } },
    { personnelCode: { contains: search, mode: "insensitive" as const } },
  ] } : {};
  try {
    const result = await prisma.$transaction(async tx => {
      const total = await tx.employeeProfile.count({ where });
      const employees = await tx.employeeProfile.findMany({ where, orderBy: [{ user: { fullName: "asc" } }, { userId: "asc" }],
        skip: (page - 1) * pageSize, take: pageSize,
        select: { userId: true, personnelCode: true, employmentStatus: true, user: { select: { fullName: true } } } });
      return { rows: employees.map(({ user, ...employee }) => ({ ...employee, fullName: user.fullName })),
        pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } };
    }, { isolationLevel: "RepeatableRead" });
    return NextResponse.json(result, { headers });
  } catch (error) {
    console.error("monthly deficit directory", error);
    return fail("دریافت فهرست کارکنان امکان‌پذیر نشد.", 500);
  }
}
