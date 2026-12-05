import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError, canCreateWithinCustomerScopes, combineCustomerWhere, customerAccessWhere, customerPermissionScopes, intersectCustomerScopes, type CustomerScope } from "./customer-directory-policy";
import { ASSIGNMENT_EVENT } from "./customer-assignment-policy";
import { CUSTOMER_CREATE, CUSTOMER_UPDATE, ORDER_VIEW, QUOTATION_VIEW, PROFILE_HISTORY_LIMIT, customerFields, parseCustomerWrite, validCustomerId } from "./customer-profile-policy";

const fail = (message: string, statusCode = 409): never => { throw new CustomerDirectoryError(message, statusCode); };
const select = { id: true, code: true, name: true, nationalId: true, partyKind:true,economicCode:true,registrationNumber:true,phone: true, mobile: true, email: true, address: true, postalCode: true, description: true, paymentTermsDays: true, isActive: true, createdAt: true, updatedAt: true } satisfies Prisma.CustomerSelect;
const serial = { isolationLevel: "Serializable" as const, timeout: 15000 };

async function grant(tx: Prisma.TransactionClient, actor: string, permission: string) {
  return checkPermission({ userId: actor, permission }, tx);
}

async function requireReadableScopes(tx: Prisma.TransactionClient, actor: string): Promise<CustomerScope[]> {
  const scopes = customerPermissionScopes(await grant(tx, actor, CUSTOMER_VIEW));
  if (scopes.length === 0) fail("مجوز مشاهده مشتریان در محدوده معتبر را ندارید.", 403);
  return scopes;
}

async function requireWriteScopes(
  tx: Prisma.TransactionClient,
  actor: string,
  permission: string,
  viewScopes: readonly CustomerScope[],
  mode: "create" | "update",
): Promise<CustomerScope[]> {
  const writeScopes = customerPermissionScopes(await grant(tx, actor, permission));
  const effective = intersectCustomerScopes(viewScopes, writeScopes);
  if (mode === "create" ? !canCreateWithinCustomerScopes(effective) : effective.length === 0) {
    fail("مجوز انجام این عملیات در محدوده مشتریان شما وجود ندارد.", 403);
  }
  return effective;
}

async function allowedGlobal(tx: Prisma.TransactionClient, actor: string, permission: string) {
  const result = await grant(tx, actor, permission);
  return result.allowed && result.scopes.includes("ALL");
}

export async function customerCreateAllowed(actor: string) {
  return prisma.$transaction(async (tx) => {
    try {
      const viewScopes = await requireReadableScopes(tx, actor);
      const createScopes = customerPermissionScopes(await grant(tx, actor, CUSTOMER_CREATE));
      return canCreateWithinCustomerScopes(intersectCustomerScopes(viewScopes, createScopes));
    } catch (error) {
      if (error instanceof CustomerDirectoryError && error.statusCode === 403) return false;
      throw error;
    }
  }, { isolationLevel: "RepeatableRead" });
}

export async function requireCustomerEditor(actor: string, id?: string) {
  return prisma.$transaction(async (tx) => {
    const viewScopes = await requireReadableScopes(tx, actor);
    const effective = await requireWriteScopes(tx, actor, id === undefined ? CUSTOMER_CREATE : CUSTOMER_UPDATE, viewScopes, id === undefined ? "create" : "update");
    if (id === undefined) return null;
    const customerId = validCustomerId(id);
    const row = await tx.customer.findFirst({
      where: combineCustomerWhere({ id: customerId }, customerAccessWhere(actor, effective)) as Prisma.CustomerWhereInput,
      select,
    });
    return row ?? fail("مشتری پیدا نشد یا در محدوده دسترسی شما نیست.", 404);
  }, { isolationLevel: "RepeatableRead" });
}

export async function readCustomerProfile(actor: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const customerId = validCustomerId(id);
    const viewScopes = await requireReadableScopes(tx, actor);
    const customer = await tx.customer.findFirst({
      where: combineCustomerWhere({ id: customerId }, customerAccessWhere(actor, viewScopes)) as Prisma.CustomerWhereInput,
      select,
    });
    // Use 404 for both unknown and inaccessible IDs to avoid customer enumeration.
    if (!customer) return fail("مشتری پیدا نشد.", 404);

    const [updateGrant, canOrders, canQuotes] = await Promise.all([
      grant(tx, actor, CUSTOMER_UPDATE),
      allowedGlobal(tx, actor, ORDER_VIEW),
      allowedGlobal(tx, actor, QUOTATION_VIEW),
    ]);
    const editScopes = intersectCustomerScopes(viewScopes, customerPermissionScopes(updateGrant));
    const canEdit = editScopes.length > 0 && Boolean(await tx.customer.findFirst({
      where: combineCustomerWhere({ id: customerId }, customerAccessWhere(actor, editScopes)) as Prisma.CustomerWhereInput,
      select: { id: true },
    }));

    const where = { customerId };
    const [orders, orderCount, quotations, quoteCount, changes] = await Promise.all([
      canOrders ? tx.salesOrder.findMany({ where, select: { id: true, orderNumber: true, status: true, orderDate: true }, orderBy: [{ orderDate: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }) : null,
      canOrders ? tx.salesOrder.count({ where }) : null,
      canQuotes ? tx.quotation.findMany({ where, select: { id: true, quoteNumber: true, status: true, issueDate: true }, orderBy: [{ issueDate: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }) : null,
      canQuotes ? tx.quotation.count({ where }) : null,
      tx.auditLog.findMany({ where: { entityType: "Customer", entityId: customerId, action: { in: ["CUSTOMER_CREATED", "CUSTOMER_UPDATED"] } }, select: { id: true, action: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }),
    ]);
    return { customer, canEdit, orders, orderCount, quotations, quoteCount, changes };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}

async function uniqueNationalId(tx: Prisma.TransactionClient, nationalId: string | null, id?: string) {
  if (!nationalId) return;
  if (await tx.customer.findFirst({ where: { ...(id ? { id: { not: id } } : {}), nationalId: { equals: nationalId, mode: "insensitive" } }, select: { id: true } })) fail("شناسه ملی یا کد ملی قبلاً ثبت شده است.");
}

export async function writeCustomer(actor: string, raw: Record<string, unknown>, id?: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const viewScopes = await requireReadableScopes(tx, actor);
      const effective = await requireWriteScopes(tx, actor, id === undefined ? CUSTOMER_CREATE : CUSTOMER_UPDATE, viewScopes, id === undefined ? "create" : "update");
      const input = parseCustomerWrite(raw, id === undefined ? "create" : "update");

      if (input.mode === "create") {
        if (await tx.customer.findFirst({ where: { code: { equals: input.code, mode: "insensitive" } }, select: { id: true } })) return fail("کد مشتری قبلاً ثبت شده است.");
        await uniqueNationalId(tx, input.fields.nationalId);
        const assignToCreator = !effective.includes("ALL");
        const row = await tx.customer.create({ data: { code: input.code, ...input.fields }, select: { id: true } });

        if (assignToCreator) {
          const actorRecord = await tx.user.findFirst({ where: { id: actor, isActive: true, accessLevel: "ERP" }, select: { id: true, fullName: true } });
          if (!actorRecord) return fail("کاربر ثبت‌کننده فعال یا دارای دسترسی ERP نیست.", 403);
          await tx.customerCrmAssignment.create({ data: { customerId: row.id, ownerUserId: actor, revision: 1 } });
          await tx.auditLog.create({ data: { actorUserId: actor, action: ASSIGNMENT_EVENT, entityType: "Customer", entityId: row.id, details: { reason: "مالکیت اولیه هنگام ثبت مشتری", previous: { owner: null, shares: [] }, next: { owner: { id: actorRecord.id, name: actorRecord.fullName }, shares: [] }, revision: 1 } } });
        }

        await tx.auditLog.create({ data: { actorUserId: actor, entityType: "Customer", entityId: row.id, action: "CUSTOMER_CREATED", details: { fields: ["code", ...customerFields], ownerUserId: assignToCreator ? actor : null } } });
        return row;
      }

      if (id === undefined) return fail("شناسه مشتری نامعتبر است.", 400);
      const customerId = validCustomerId(id);
      const accessWhere = customerAccessWhere(actor, effective);
      const current = await tx.customer.findFirst({
        where: combineCustomerWhere({ id: customerId }, accessWhere) as Prisma.CustomerWhereInput,
        select,
      });
      if (!current) return fail("مشتری پیدا نشد یا در محدوده دسترسی شما نیست.", 404);
      if (current.updatedAt.getTime() !== input.stamp.getTime()) return fail("اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      const changedFields = customerFields.filter((key) => current[key] !== input.fields[key]);
      if (!changedFields.length) return { id: customerId };
      if (changedFields.includes("nationalId")) await uniqueNationalId(tx, input.fields.nationalId, customerId);
      const changed = await tx.customer.updateMany({
        where: combineCustomerWhere({ id: customerId, updatedAt: input.stamp }, accessWhere) as Prisma.CustomerWhereInput,
        data: input.fields,
      });
      if (changed.count !== 1) return fail("اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      await tx.auditLog.create({ data: { actorUserId: actor, entityType: "Customer", entityId: customerId, action: "CUSTOMER_UPDATED", details: { fields: changedFields, wasActive: current.isActive, isActive: input.fields.isActive } } });
      return { id: customerId };
    }, serial);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error) {
      if (error.code === "P2002") return fail("کد یا شناسه تکراری است.");
      if (error.code === "P2034") return fail("تداخل ثبت هم‌زمان؛ صفحه را تازه‌سازی و دوباره تلاش کنید.");
    }
    throw error;
  }
}
