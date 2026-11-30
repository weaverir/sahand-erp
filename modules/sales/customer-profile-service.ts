import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "./customer-directory-policy";
import { CUSTOMER_CREATE, CUSTOMER_UPDATE, ORDER_VIEW, QUOTATION_VIEW, PROFILE_HISTORY_LIMIT, customerFields, isGlobalCustomerGrant, parseCustomerWrite, validCustomerId } from "./customer-profile-policy";
const fail = (message: string, statusCode = 409): never => { throw new CustomerDirectoryError(message, statusCode); };
const select = { id: true, code: true, name: true, nationalId: true, phone: true, mobile: true, email: true, address: true, postalCode: true, description: true, paymentTermsDays: true, isActive: true, createdAt: true, updatedAt: true } satisfies Prisma.CustomerSelect;
const serial = { isolationLevel: "Serializable" as const, timeout: 15000 };
async function allowed(tx: Prisma.TransactionClient, actor: string, permission: string) { return isGlobalCustomerGrant(await checkPermission({ userId: actor, permission }, tx)); }
async function requireGlobal(tx: Prisma.TransactionClient, actor: string, permission: string) { if (!await allowed(tx, actor, permission)) fail("مجوز سراسری لازم است.", 403); }
export async function customerCreateAllowed(actor: string) {
  return prisma.$transaction(async tx => { await requireGlobal(tx, actor, CUSTOMER_VIEW); return allowed(tx, actor, CUSTOMER_CREATE); }, { isolationLevel: "RepeatableRead" });
}
export async function requireCustomerEditor(actor: string, id?: string) {
  return prisma.$transaction(async tx => {
    await requireGlobal(tx, actor, CUSTOMER_VIEW);
    await requireGlobal(tx, actor, id === undefined ? CUSTOMER_CREATE : CUSTOMER_UPDATE);
    if (id === undefined) return null;
    const row = await tx.customer.findUnique({ where: { id: validCustomerId(id) }, select });
    return row ?? fail("مشتری پیدا نشد.", 404);
  }, { isolationLevel: "RepeatableRead" });
}
export async function readCustomerProfile(actor: string, id: string) {
  return prisma.$transaction(async tx => {
    await requireGlobal(tx, actor, CUSTOMER_VIEW);
    const customer = await tx.customer.findUnique({ where: { id: validCustomerId(id) }, select });
    if (!customer) return fail("مشتری پیدا نشد.", 404);
    const [canEdit, canOrders, canQuotes] = await Promise.all([allowed(tx, actor, CUSTOMER_UPDATE), allowed(tx, actor, ORDER_VIEW), allowed(tx, actor, QUOTATION_VIEW)]);
    const where = { customerId: id };
    const [orders, orderCount, quotations, quoteCount, changes] = await Promise.all([
      canOrders ? tx.salesOrder.findMany({ where, select: { id: true, orderNumber: true, status: true, orderDate: true }, orderBy: [{ orderDate: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }) : null,
      canOrders ? tx.salesOrder.count({ where }) : null,
      canQuotes ? tx.quotation.findMany({ where, select: { id: true, quoteNumber: true, status: true, issueDate: true }, orderBy: [{ issueDate: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }) : null,
      canQuotes ? tx.quotation.count({ where }) : null,
      tx.auditLog.findMany({ where: { entityType: "Customer", entityId: id, action: { in: ["CUSTOMER_CREATED", "CUSTOMER_UPDATED"] } }, select: { id: true, action: true, createdAt: true }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: PROFILE_HISTORY_LIMIT }),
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
    return await prisma.$transaction(async tx => {
      await requireGlobal(tx, actor, CUSTOMER_VIEW);
      await requireGlobal(tx, actor, id === undefined ? CUSTOMER_CREATE : CUSTOMER_UPDATE);
      const input = parseCustomerWrite(raw, id === undefined ? "create" : "update");
      if (input.mode === "create") {
        if (await tx.customer.findFirst({ where: { code: { equals: input.code, mode: "insensitive" } }, select: { id: true } })) return fail("کد مشتری قبلاً ثبت شده است.");
        await uniqueNationalId(tx, input.fields.nationalId);
        const row = await tx.customer.create({ data: { code: input.code, ...input.fields }, select: { id: true } });
        await tx.auditLog.create({ data: { actorUserId: actor, entityType: "Customer", entityId: row.id, action: "CUSTOMER_CREATED", details: { fields: ["code", ...customerFields] } } });
        return row;
      }
      if (id === undefined) return fail("شناسه مشتری نامعتبر است.", 400);
      const current = await tx.customer.findUnique({ where: { id: validCustomerId(id) }, select });
      if (!current) return fail("مشتری پیدا نشد.", 404);
      if (current.updatedAt.getTime() !== input.stamp.getTime()) return fail("اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      const changedFields = customerFields.filter(key => current[key] !== input.fields[key]);
      if (!changedFields.length) return { id };
      if (changedFields.includes("nationalId")) await uniqueNationalId(tx, input.fields.nationalId, id);
      const changed = await tx.customer.updateMany({ where: { id, updatedAt: input.stamp }, data: input.fields });
      if (changed.count !== 1) return fail("اطلاعات تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      await tx.auditLog.create({ data: { actorUserId: actor, entityType: "Customer", entityId: id, action: "CUSTOMER_UPDATED", details: { fields: changedFields, wasActive: current.isActive, isActive: input.fields.isActive } } });
      return { id };
    }, serial);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error) {
      if (error.code === "P2002") return fail("کد یا شناسه تکراری است.");
      if (error.code === "P2034") return fail("تداخل ثبت هم‌زمان؛ صفحه را تازه‌سازی و دوباره تلاش کنید.");
    }
    throw error;
  }
}
