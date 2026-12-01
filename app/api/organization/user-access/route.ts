import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { assertSameOriginRequest } from "@/modules/auth/auth.middleware";
import { requireOrganizationAccess, OrganizationApiError, jsonError, parseDate } from "@/modules/organization/organization-api";
import { canAssignDirectRole, canEditRole, isDirectScope, isProtectedRole, protectedRoleKeys, businessSystemRoleKeys } from "@/modules/permissions/direct-access-policy";
import { getUserPermissionSnapshot } from "@/modules/permissions/access-control";

const reply = (data: unknown, status = 200) => NextResponse.json({ success: true, data }, { status, headers: { "Cache-Control": "private, no-store" } });
const invalid = (message: string, status = 400): never => { throw new OrganizationApiError(message, status); };
const roleSelect = { id: true, key: true, name: true, isSystem: true, isActive: true } as const;
const targetWhere = { isActive: true, accessLevel: "ERP" as const, isSystem: false, roles: { none: { role: { key: { in: [...protectedRoleKeys] } } } } };

async function admin(write = false) {
  const access = await requireOrganizationAccess(write ? "organization.access.manage" : "organization.access.view");
  if (!access.isSystemAdmin && !access.isSuperAdmin) invalid("مدیریت دسترسی فردی فقط در اختیار مدیر فنی مجاز است.", 403);
  return access.actor;
}
function str(value: unknown, label: string, max = 128): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) return invalid(`${label} معتبر نیست.`);
  return value.trim();
}
function expiry(value: unknown) {
  const date = parseDate(value, "تاریخ انقضا", true);
  if (date && date.getTime() <= Date.now()) invalid("تاریخ انقضا باید در آینده باشد.");
  return date;
}
async function target(tx: Pick<Prisma.TransactionClient, "user">, actorId: string, userId: string) {
  if (actorId === userId) invalid("تغییر دسترسی حساب خودتان مجاز نیست.", 403);
  const user = await tx.user.findFirst({ where: { ...targetWhere, id: userId }, select: { id: true } });
  if (!user) invalid("کاربر فعال و قابل مدیریت یافت نشد.", 404);
}
function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
async function audit(tx: Prisma.TransactionClient, actorUserId: string, entityType: string, entityId: string, action: string, before: unknown, after: unknown) {
  await tx.organizationAuditLog.create({ data: { actorUserId, entityType, entityId, action,
    ...(before == null ? {} : { beforeData: json(before) }), ...(after == null ? {} : { afterData: json(after) }) } });
}

export async function GET(request: NextRequest) {
  try {
    const actor = await admin();
    const userId = request.nextUrl.searchParams.get("userId");
    if (!userId) {
      const [users, roles, permissions] = await Promise.all([
        prisma.user.findMany({ where: { ...targetWhere, id: { not: actor.id } }, select: { id: true, username: true, fullName: true }, orderBy: { fullName: "asc" } }),
        prisma.role.findMany({ where: { isActive: true }, select: { ...roleSelect, permissions: { select: { permissionId: true, isAllowed: true, scope: true } } }, orderBy: { name: "asc" } }),
        prisma.permission.findMany({ where: { module: { isActive: true } }, select: { id: true, key: true, name: true, module: { select: { name: true } } }, orderBy: { key: "asc" } }),
      ]);
      return reply({ users, roles: roles.filter(canAssignDirectRole).map(role => ({ ...role, editable: canEditRole(role) })), permissions });
    }
    await target(prisma, actor.id, userId);
    const [roles, permissions, effective] = await Promise.all([
      prisma.userRole.findMany({ where: { userId, isActive: true }, include: { role: { select: roleSelect } }, orderBy: { createdAt: "desc" } }),
      prisma.userPermission.findMany({ where: { userId, isActive: true }, include: { permission: { select: { id: true, key: true, name: true } } }, orderBy: { createdAt: "desc" } }),
      getUserPermissionSnapshot(userId),
    ]);
    return reply({ roles: roles.map(grant => ({ ...grant, revocable: canAssignDirectRole({ ...grant.role, isActive: true }) })), permissions, effective });
  } catch (error) { return jsonError(error); }
}

export async function POST(request: NextRequest) {
  try {
    try { assertSameOriginRequest(request); } catch { invalid("مبدأ درخواست مجاز نیست.", 403); }
    const actor = await admin(true);
    const raw: unknown = await request.json().catch(() => null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid("درخواست نامعتبر است.");
    const body = raw as Record<string, unknown>;
    const result = await prisma.$transaction(async tx => {
      if (body.action === "SAVE_ROLE") {
        const name = str(body.name, "نام نقش", 120);
        const roleId = body.roleId == null || body.roleId === "" ? null : str(body.roleId, "نقش");
        const previous = roleId ? await tx.role.findUnique({ where: { id: roleId }, include: { permissions: true } }) : null;
        if (roleId && (!previous || !canEditRole(previous))) return invalid("نقش سیستمی یا محافظت‌شده قابل ویرایش نیست.", 403);
        const key = previous?.key ?? str(body.key, "کد نقش", 64);
        if (!previous && (!/^[a-z][a-z0-9_.-]{1,63}$/.test(key) || isProtectedRole(key) || (businessSystemRoleKeys as readonly string[]).includes(key))) return invalid("کد نقش رزروشده یا نامعتبر است؛ نقش‌های مدیریتی موجود را انتخاب کنید.");
        if (!Array.isArray(body.permissions)) return invalid("فهرست مجوزهای نقش نامعتبر است.");
        const items = body.permissions.map((rawItem: unknown) => {
          if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) return invalid("مجوز نامعتبر است.");
          const item = rawItem as Record<string, unknown>;
          const permissionId = str(item.permissionId, "مجوز");
          if (!isDirectScope(item.scope) || typeof item.isAllowed !== "boolean") return invalid("محدوده یا وضعیت مجوز نامعتبر است.");
          return { permissionId, scope: item.scope, isAllowed: item.isAllowed };
        });
        const ids = [...new Set(items.map(item => item.permissionId))];
        if (ids.length !== items.length || ids.length !== await tx.permission.count({ where: { id: { in: ids }, module: { isActive: true } } })) return invalid("مجوز تکراری، نامعتبر یا غیرفعال است.");
        // Role keys are immutable. Editing a custom role intentionally affects its existing assignees.
        const role = previous ? await tx.role.update({ where: { id: previous.id }, data: { name } }) : await tx.role.create({ data: { key, name, isSystem: false } });
        await tx.rolePermission.deleteMany({ where: { roleId: role.id, permission: { module: { isActive: true } } } });
        if (items.length) await tx.rolePermission.createMany({ data: items.map(item => ({ ...item, roleId: role.id })) });
        await audit(tx, actor.id, "Role", role.id, previous ? "CUSTOM_ROLE_UPDATED" : "CUSTOM_ROLE_CREATED", previous, { ...role, permissions: items });
        return { id: role.id };
      }
      const userId = str(body.userId, "کاربر");
      await target(tx, actor.id, userId);
      if (body.action === "GRANT_ROLE") {
        const roleId = str(body.roleId, "نقش");
        const role = await tx.role.findUnique({ where: { id: roleId }, select: roleSelect });
        if (!role || !canAssignDirectRole(role)) return invalid("نقش قابل اختصاص نیست.", 403);
        const expiresAt = expiry(body.expiresAt);
        const where = { userId_roleId: { userId, roleId } };
        const before = await tx.userRole.findUnique({ where });
        const after = await tx.userRole.upsert({ where, create: { userId, roleId, assignedById: actor.id, expiresAt, isActive: true }, update: { assignedById: actor.id, expiresAt, isActive: true } });
        await audit(tx, actor.id, "UserRole", after.id, "USER_ROLE_GRANTED", before, after);
        return after;
      }
      if (body.action === "SET_PERMISSION") {
        const permissionId = str(body.permissionId, "مجوز");
        if (!isDirectScope(body.scope) || typeof body.isAllowed !== "boolean") return invalid("محدوده یا وضعیت مجوز نامعتبر است.");
        const permission = await tx.permission.findFirst({ where: { id: permissionId, module: { isActive: true } }, select: { id: true } });
        if (!permission) return invalid("مجوز فعال یافت نشد.", 404);
        const data = { scope: body.scope, isAllowed: body.isAllowed, isActive: true, expiresAt: expiry(body.expiresAt), assignedById: actor.id };
        const where = { userId_permissionId: { userId, permissionId } };
        const before = await tx.userPermission.findUnique({ where });
        const after = await tx.userPermission.upsert({ where, create: { userId, permissionId, ...data }, update: data });
        await audit(tx, actor.id, "UserPermission", after.id, "USER_PERMISSION_UPSERTED", before, after);
        return after;
      }
      if (body.action === "REVOKE_ROLE") {
        const id = str(body.id, "دسترسی");
        const before = await tx.userRole.findFirst({ where: { id, userId }, include: { role: { select: roleSelect } } });
        if (!before || !canAssignDirectRole({ ...before.role, isActive: true })) return invalid("نقش قابل لغو یافت نشد.", 404);
        const after = await tx.userRole.update({ where: { id }, data: { isActive: false } });
        await audit(tx, actor.id, "UserRole", id, "USER_ROLE_REVOKED", before, after);
        return after;
      }
      if (body.action === "REVOKE_PERMISSION") {
        const id = str(body.id, "دسترسی");
        const before = await tx.userPermission.findFirst({ where: { id, userId } });
        if (!before) return invalid("مجوز فردی یافت نشد.", 404);
        const after = await tx.userPermission.update({ where: { id }, data: { isActive: false } });
        await audit(tx, actor.id, "UserPermission", id, "USER_PERMISSION_REVOKED", before, after);
        return after;
      }
      return invalid("عملیات نامعتبر است.");
    });
    return reply(result);
  } catch (error) { return jsonError(error); }
}
