import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";
import { ASSIGNMENT_EVENT, CUSTOMER_ASSIGN, assignmentChanged, canManageAssignment, parseAssignmentInput, recipientEligibility } from "./customer-assignment-policy";
const fail = (message: string, code = 409): never => { throw new CustomerDirectoryError(message, code); };
const personSelect = { id: true, fullName: true, username: true } satisfies Prisma.UserSelect;
const currentSelect = { revision: true, ownerUserId: true, owner: { select: personSelect }, shares: { select: { userId: true, user: { select: personSelect } }, orderBy: { userId: "asc" } } } satisfies Prisma.CustomerCrmAssignmentSelect;
const activeErp = { isActive: true, accessLevel: "ERP" as const };
async function allowed(tx: Prisma.TransactionClient, actor: string) {
  const view = await checkPermission({ userId: actor, permission: CUSTOMER_VIEW }, tx);
  if (!view.allowed || !view.scopes.includes("ALL")) return false;
  return canManageAssignment(view, await checkPermission({ userId: actor, permission: CUSTOMER_ASSIGN }, tx));
}
async function requireManager(tx: Prisma.TransactionClient, actor: string) {
  if (!await allowed(tx, actor)) fail("مجوز سراسری مشاهده و تخصیص مشتری لازم است.", 403);
}
export async function customerAssignmentAllowed(actor: string) {
  return prisma.$transaction(tx => allowed(tx, actor), { isolationLevel: "RepeatableRead" });
}
async function recipient(tx: Prisma.TransactionClient, id: string) {
  const user = await tx.user.findFirst({ where: { id, ...activeErp }, select: personSelect });
  if (!user) return fail("یکی از کاربران انتخاب‌شده فعال یا دارای دسترسی ERP نیست.", 409);
  return { ...user, ...recipientEligibility(await checkPermission({ userId: id, permission: CUSTOMER_VIEW }, tx)) };
}
export async function readCustomerAssignment(actor: string, rawId: string) {
  return prisma.$transaction(async tx => {
    await requireManager(tx, actor);
    const id = validCustomerId(rawId);
    const customer = await tx.customer.findUnique({ where: { id }, select: { id: true, name: true, code: true } });
    if (!customer) return fail("مشتری پیدا نشد.", 404);
    const current = await tx.customerCrmAssignment.findUnique({ where: { customerId: id }, select: currentSelect });
    const users = await tx.user.findMany({ where: activeErp, select: personSelect, orderBy: [{ fullName: "asc" }, { id: "asc" }] });
    const candidates: Array<(typeof users)[number] & { canOwn: boolean; canShare: boolean }> = [];
    // Bound simultaneous permission queries. Only currently eligible accounts are offered.
    for (let offset = 0; offset < users.length; offset += 20) {
      const batch = await Promise.all(users.slice(offset, offset + 20).map(async user => ({ ...user, ...recipientEligibility(await checkPermission({ userId: user.id, permission: CUSTOMER_VIEW }, tx)) })));
      candidates.push(...batch.filter(u => u.canOwn || u.canShare));
    }
    for (const user of [current?.owner, ...(current?.shares.map(s => s.user) ?? [])]) {
      if (user && !candidates.some(c => c.id === user.id)) candidates.push({ ...user, canOwn: false, canShare: false });
    }
    const history = await tx.auditLog.findMany({ where: { entityType: "Customer", entityId: id, action: ASSIGNMENT_EVENT }, select: { id: true, createdAt: true, details: true, actor: { select: { fullName: true } } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 });
    return { customer, revision: current?.revision ?? 0, ownerUserId: current?.ownerUserId ?? null, shareIds: current?.shares.map(s => s.userId) ?? [], candidates, history };
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
export async function writeCustomerAssignment(actor: string, rawId: string, raw: Record<string, unknown>) {
  try {
    return await prisma.$transaction(async tx => {
      await requireManager(tx, actor);
      const id = validCustomerId(rawId);
      const next = parseAssignmentInput(raw);
      if (!await tx.customer.findUnique({ where: { id }, select: { id: true } })) return fail("مشتری پیدا نشد.", 404);
      const current = await tx.customerCrmAssignment.findUnique({ where: { customerId: id }, select: currentSelect });
      if ((current?.revision ?? 0) !== next.revision) return fail("تخصیص مشتری تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      const prior = { ownerUserId: current?.ownerUserId ?? null, shareIds: current?.shares.map(s => s.userId) ?? [] };
      if (!assignmentChanged(prior, next)) return { changed: false };
      const owner = next.ownerUserId ? await recipient(tx, next.ownerUserId) : null;
      if (owner && !owner.canOwn) return fail("مسئول انتخاب‌شده مجوز مشاهده مشتری با محدوده مناسب ندارد.");
      const shares = [];
      for (const userId of next.shareIds) {
        const user = await recipient(tx, userId);
        if (!user.canShare) return fail("یکی از کاربران مجوز مشاهده اشتراکی مشتری را ندارد.");
        shares.push(user);
      }
      if (current) {
        const changed = await tx.customerCrmAssignment.updateMany({ where: { customerId: id, revision: next.revision }, data: { ownerUserId: next.ownerUserId, revision: { increment: 1 } } });
        if (changed.count !== 1) return fail("تخصیص مشتری تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      } else {
        await tx.customerCrmAssignment.create({ data: { customerId: id, ownerUserId: next.ownerUserId, revision: 1 } });
      }
      const removed = prior.shareIds.filter(userId => !next.shareIds.includes(userId));
      const added = next.shareIds.filter(userId => !prior.shareIds.includes(userId));
      if (removed.length) await tx.customerCrmShare.deleteMany({ where: { customerId: id, userId: { in: removed } } });
      if (added.length) await tx.customerCrmShare.createMany({ data: added.map(userId => ({ customerId: id, userId })) });
      const snapshot = (user: { id: string; fullName: string } | null) => user ? { id: user.id, name: user.fullName } : null;
      await tx.auditLog.create({ data: { actorUserId: actor, action: ASSIGNMENT_EVENT, entityType: "Customer", entityId: id, details: { reason: next.reason, previous: { owner: snapshot(current?.owner ?? null), shares: current?.shares.map(s => snapshot(s.user)) ?? [] }, next: { owner: snapshot(owner), shares: shares.map(snapshot) }, revision: next.revision + 1 } } });
      return { changed: true };
    }, { isolationLevel: "Serializable", timeout: 30000 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034" || error.code === "P2003")) return fail("تداخل هم‌زمان یا تغییر وضعیت کاربران؛ صفحه را تازه‌سازی کنید.");
    throw error;
  }
}
