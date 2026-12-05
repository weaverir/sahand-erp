import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError, customerPermissionScopes, intersectCustomerScopes, customerAccessWhere, combineCustomerWhere, type CustomerScope } from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";
import { ACTIVITY_VIEW, ACTIVITY_CREATE, ACTIVITY_PAGE_SIZE, parseActivity } from "./customer-activity-policy";
import { FOLLOW_UP_VIEW, FOLLOW_UP_UPDATE } from "./customer-follow-up-policy";
const fail = (message: string, status = 403): never => { throw new CustomerDirectoryError(message, status); };
const readConfig = { isolationLevel: "RepeatableRead" as const, timeout: 20000 };
const writeConfig = { isolationLevel: "Serializable" as const, timeout: 30000 };
async function readable(tx: Prisma.TransactionClient, actor: string) {
  const customer = customerPermissionScopes(await checkPermission({ userId: actor, permission: CUSTOMER_VIEW }, tx));
  const activity = customerPermissionScopes(await checkPermission({ userId: actor, permission: ACTIVITY_VIEW }, tx));
  return intersectCustomerScopes(customer, activity);
}
async function writable(tx: Prisma.TransactionClient, actor: string, view: CustomerScope[]) {
  return intersectCustomerScopes(view, customerPermissionScopes(await checkPermission({ userId: actor, permission: ACTIVITY_CREATE }, tx)));
}
function customerWhere(actor: string, id: string, scopes: CustomerScope[]): Prisma.CustomerWhereInput {
  if (!scopes.length) return fail("مجوز ارتباطات در محدوده معتبر وجود ندارد.");
  return combineCustomerWhere({ id }, customerAccessWhere(actor, scopes)) as Prisma.CustomerWhereInput;
}
export async function customerActivitySummary(actor: string, rawId: string) {
  const id = validCustomerId(rawId);
  return prisma.$transaction(async tx => {
    const scopes = await readable(tx, actor);
    if (!scopes.length) return null;
    const customer = await tx.customer.findFirst({ where: customerWhere(actor, id, scopes), select: { id: true } });
    if (!customer) return null;
    const latest = await tx.customerCrmActivity.findFirst({ where: { customerId: id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { occurredAt: true } });
    return { latest: latest?.occurredAt ?? null };
  }, readConfig);
}
export async function readCustomerActivities(actor: string, rawId: string, requestedPage: number) {
  const id = validCustomerId(rawId);
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 || requestedPage > 9999999) return fail("شماره صفحه نامعتبر است.", 400);
  return prisma.$transaction(async tx => {
    const scopes = await readable(tx, actor);
    const customer = await tx.customer.findFirst({ where: customerWhere(actor, id, scopes), select: { id: true, code: true, name: true, isActive: true } });
    if (!customer) return fail("مشتری پیدا نشد یا در محدوده دسترسی شما نیست.", 404);
    const write = await writable(tx, actor, scopes);
    const canCreate = customer.isActive && write.length > 0 && Boolean(await tx.customer.findFirst({ where: customerWhere(actor, id, write), select: { id: true } }));
    const followUpView = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_VIEW }, tx));
    const followUpUpdate = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_UPDATE }, tx));
    const followUpScopes = intersectCustomerScopes(intersectCustomerScopes(write, followUpView), followUpUpdate);
    const canCreateFollowUp = customer.isActive && followUpScopes.length > 0 && Boolean(await tx.customer.findFirst({ where: customerWhere(actor, id, followUpScopes), select: { id: true } }));
    const count = await tx.customerCrmActivity.count({ where: { customerId: id } });
    const pageCount = Math.max(1, Math.ceil(count / ACTIVITY_PAGE_SIZE));
    const page = Math.min(requestedPage, pageCount);
    const rows = await tx.customerCrmActivity.findMany({ where: { customerId: id }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], skip: (page - 1) * ACTIVITY_PAGE_SIZE, take: ACTIVITY_PAGE_SIZE, select: { id: true, type: true, outcome: true, subject: true, notes: true, occurredAt: true, followUpOn: true, createdAt: true, createdBy: { select: { fullName: true } }, followUp: { select: { id: true, status: true, dueOn: true } } } });
    return { customer, canCreate, canCreateFollowUp, rows, count, page, pageCount };
  }, readConfig);
}
export async function createCustomerActivity(actor: string, rawId: string, raw: Record<string, unknown>) {
  const id = validCustomerId(rawId);
  const input = parseActivity(raw);
  try {
    return await prisma.$transaction(async tx => {
      const scopes = await readable(tx, actor);
      const write = await writable(tx, actor, scopes);
      const customer = await tx.customer.findFirst({ where: customerWhere(actor, id, write), select: { id: true, isActive: true } });
      if (!customer) return fail("مشتری پیدا نشد یا اجازه ثبت ارتباط ندارید.", 404);
      if (!customer.isActive) return fail("ثبت ارتباط جدید برای مشتری غیرفعال مجاز نیست.", 409);
      if (input.outcome === "FOLLOW_UP") {
        const followUpView = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_VIEW }, tx));
        const followUpUpdate = customerPermissionScopes(await checkPermission({ userId: actor, permission: FOLLOW_UP_UPDATE }, tx));
        const followUpScopes = intersectCustomerScopes(intersectCustomerScopes(write, followUpView), followUpUpdate);
        if (!followUpScopes.length || !await tx.customer.findFirst({ where: customerWhere(actor, id, followUpScopes), select: { id: true } })) {
          return fail("برای ایجاد پیگیری، مجوز مشاهده و مدیریت کارتابل پیگیری در محدوده این مشتری لازم است.", 403);
        }
      }
      const previous = await tx.customerCrmActivity.findUnique({ where: { requestId: input.requestId } });
      if (previous) {
        if (previous.customerId === id && previous.createdById === actor && previous.type === input.type && previous.outcome === input.outcome && previous.subject === input.subject && previous.notes === input.notes && previous.occurredAt.getTime() === input.occurredAt.getTime() && (previous.followUpOn?.getTime() ?? null) === (input.followUpOn?.getTime() ?? null)) return { id: previous.id };
        return fail("شناسه ثبت قبلاً استفاده شده است؛ صفحه را تازه‌سازی کنید.", 409);
      }
      const row = await tx.customerCrmActivity.create({ data: { ...input, customerId: id, createdById: actor }, select: { id: true } });
      if (input.outcome === "FOLLOW_UP" && input.followUpOn) {
        const followUp = await tx.customerCrmFollowUp.create({
          data: {
            customerId: id,
            activityId: row.id,
            requestId: `activity:${row.id}`,
            assignedToId: actor,
            createdById: actor,
            title: input.subject,
            notes: input.notes,
            dueOn: input.followUpOn,
          },
          select: { id: true },
        });
        await tx.customerCrmFollowUpEvent.create({ data: {
          followUpId: followUp.id,
          actorUserId: actor,
          action: "CREATE",
          fromDueOn: null,
          toDueOn: input.followUpOn,
          note: "پیگیری از ثبت ارتباط ایجاد شد.",
          version: 1,
        } });
        await tx.auditLog.create({ data: {
          actorUserId: actor,
          action: "CUSTOMER_CRM_FOLLOWUP_CREATED",
          entityType: "CustomerCrmFollowUp",
          entityId: followUp.id,
          details: { customerId: id, activityId: row.id, dueOn: input.followUpOn.toISOString().slice(0, 10) },
        } });
      }
      await tx.auditLog.create({ data: { actorUserId: actor, action: "CUSTOMER_CRM_ACTIVITY_CREATED", entityType: "CustomerCrmActivity", entityId: row.id, details: { customerId: id, type: input.type, outcome: input.outcome } } });
      return row;
    }, writeConfig);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (code === "P2002" || code === "P2034" || code === "P2003") return fail("ثبت هم‌زمان یا تغییر اطلاعات رخ داده است؛ دوباره تلاش کنید.", 409);
    throw error;
  }
}
