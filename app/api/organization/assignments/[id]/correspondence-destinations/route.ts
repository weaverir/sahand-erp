import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { requireOrganizationAccess, OrganizationApiError, jsonError } from "@/modules/organization/organization-api";
import { checkPermission } from "@/modules/permissions/access-control";
import { parseDestinationRule } from "@/modules/correspondence/referral-scope";

type Context = { params: Promise<{ id: string }> };
const active = (now: Date) => ({ status: "ACTIVE" as const, startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }], user: { isActive: true, accessLevel: "ERP" as const } });
async function authorize(permission: string) {
  const authorization = await requireOrganizationAccess(permission);
  if (!authorization.isSystemAdmin && !authorization.isSuperAdmin) {
    const grant = await checkPermission({ userId: authorization.actor.id, permission });
    if (!grant.allowed || !grant.scopes.includes("ALL")) throw new OrganizationApiError("مجوز سراسری مدیریت دسترسی لازم است.", 403);
  }
  return authorization.actor;
}
function fail(error: unknown) {
  if (error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "P2002")) return NextResponse.json({ error: "تنظیمات هم‌زمان تغییر کرده است؛ دوباره دریافت کنید." }, { status: 409 });
  if (error instanceof Error && "statusCode" in error && typeof error.statusCode === "number") return NextResponse.json({ error: error.message }, { status: error.statusCode });
  return jsonError(error);
}
export async function GET(_request: NextRequest, context: Context) {
  try {
    await authorize("organization.access.view");
    const { id } = await context.params;
    const data = await prisma.$transaction(async tx => {
      const actor = await tx.employeeAssignment.findUnique({ where: { id }, select: { userId: true } });
      if (!actor) throw new OrganizationApiError("انتصاب پیدا نشد.", 404);
      const [rules, units, targets] = await Promise.all([
        tx.correspondenceDestinationRule.findMany({ where: { assignmentId: id }, select: { action: true, mode: true, unitIds: true, targetAssignmentIds: true, version: true } }),
        tx.organizationUnit.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 2001 }),
        tx.employeeAssignment.findMany({ where: { ...active(new Date()), userId: { not: actor.userId } }, select: { id: true, responsibilityTitle: true, organizationUnit: { select: { name: true } }, user: { select: { fullName: true } } }, orderBy: { id: "asc" }, take: 2001 }),
      ]);
      if (units.length > 2000 || targets.length > 2000) throw new OrganizationApiError("فهرست سازمان بیش از ظرفیت این صفحه است.", 409);
      return { rules, units, targets };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return fail(error); }
}
export async function PUT(request: NextRequest, context: Context) {
  try {
    assertSameOriginRequest(request);
    const actor = await authorize("organization.access.manage");
    const { id } = await context.params;
    let command: ReturnType<typeof parseDestinationRule>;
    try { command = parseDestinationRule(await request.json()); }
    catch (error) { throw new OrganizationApiError(error instanceof Error ? error.message : "ورودی نامعتبر است."); }
    const { expectedVersion, action, ...fields } = command;
    const saved = await prisma.$transaction(async tx => {
      const assignment = await tx.employeeAssignment.findFirst({ where: { id, ...active(new Date()) }, select: { userId: true } });
      if (!assignment) throw new OrganizationApiError("انتصاب فعال پیدا نشد.", 404);
      const permission = await tx.permission.findFirst({ where: { key: `correspondence.referral.${action}`, module: { isActive: true } }, select: { id: true } });
      if (!permission) throw new OrganizationApiError("مجوز مربوط فعال نیست.", 409);
      const key = { assignmentId: id, action };
      const before = await tx.correspondenceDestinationRule.findUnique({ where: { assignmentId_action: key }, select: { action: true, mode: true, unitIds: true, targetAssignmentIds: true, version: true } });
      if ((before?.version ?? 0) !== expectedVersion) throw new OrganizationApiError("تنظیمات تغییر کرده است؛ دوباره دریافت کنید.", 409);
      const [unitCount, targetCount] = await Promise.all([
        tx.organizationUnit.count({ where: { id: { in: fields.unitIds }, status: "ACTIVE" } }),
        tx.employeeAssignment.count({ where: { id: { in: fields.targetAssignmentIds }, ...active(new Date()), userId: { not: assignment.userId } } }),
      ]);
      if (unitCount !== fields.unitIds.length || targetCount !== fields.targetAssignmentIds.length) throw new OrganizationApiError("یک یا چند مقصد معتبر یا فعال نیست.", 409);
      const after = { action, ...fields, version: expectedVersion + 1 };
      if (before) {
        const changed = await tx.correspondenceDestinationRule.updateMany({ where: { ...key, version: expectedVersion }, data: { ...fields, version: after.version } });
        if (changed.count !== 1) throw new OrganizationApiError("تنظیمات هم‌زمان تغییر کرده است.", 409);
      } else {
        await tx.correspondenceDestinationRule.create({ data: { ...key, ...fields } });
      }
      await tx.organizationAuditLog.create({ data: { actorUserId: actor.id, entityType: "EmployeeAssignment", entityId: id, action: "CORRESPONDENCE_DESTINATIONS_CHANGED", beforeData: before ?? Prisma.JsonNull, afterData: after } });
      return after;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ data: saved }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return fail(error); }
}
