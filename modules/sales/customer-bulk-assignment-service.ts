import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "./customer-directory-policy";
import { ASSIGNMENT_EVENT, CUSTOMER_ASSIGN, canManageAssignment, recipientEligibility } from "./customer-assignment-policy";
import { BULK_ASSIGNMENT_PAGE_SIZE, parseBulkCustomerAssignmentInput, type BulkAssignmentQuery } from "./customer-bulk-assignment-policy";

const ACTIVE_ERP_USER = { isActive: true, accessLevel: "ERP" as const };
const PERSON_SELECT = { id: true, fullName: true, username: true } satisfies Prisma.UserSelect;
const fail = (message: string, statusCode = 409): never => { throw new CustomerDirectoryError(message, statusCode); };

async function requireAssignmentManager(tx: Prisma.TransactionClient, actor: string) {
  const view = await checkPermission({ userId: actor, permission: CUSTOMER_VIEW }, tx);
  const assign = await checkPermission({ userId: actor, permission: CUSTOMER_ASSIGN }, tx);
  if (!canManageAssignment(view, assign)) fail("برای توزیع گروهی مشتریان به مجوز سراسری مشاهده و تخصیص نیاز دارید.", 403);
}

async function eligibleOwners(tx: Prisma.TransactionClient) {
  const users = await tx.user.findMany({ where: ACTIVE_ERP_USER, select: PERSON_SELECT, orderBy: [{ fullName: "asc" }, { id: "asc" }] });
  const eligible: Array<(typeof users)[number]> = [];
  for (let offset = 0; offset < users.length; offset += 20) {
    const batch = await Promise.all(users.slice(offset, offset + 20).map(async (user) => {
      const grant = await checkPermission({ userId: user.id, permission: CUSTOMER_VIEW }, tx);
      return { user, canOwn: recipientEligibility(grant).canOwn };
    }));
    eligible.push(...batch.filter((item) => item.canOwn).map((item) => item.user));
  }
  return eligible;
}

export async function readBulkAssignmentWorkspace(actor: string, query: BulkAssignmentQuery) {
  return prisma.$transaction(async (tx) => {
    await requireAssignmentManager(tx, actor);
    const unassignedWhere: Prisma.CustomerWhereInput = {
      isActive: true,
      OR: [
        { crmAssignment: { is: null } },
        { crmAssignment: { is: { ownerUserId: null } } },
      ],
    };
    const searchWhere: Prisma.CustomerWhereInput = query.q ? {
      OR: [
        { name: { contains: query.q, mode: "insensitive" } },
        { code: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q } },
        { mobile: { contains: query.q } },
      ],
    } : {};
    const where = (query.q ? { AND: [unassignedWhere, searchWhere] } : unassignedWhere) satisfies Prisma.CustomerWhereInput;
    const [total, owners] = await Promise.all([
      tx.customer.count({ where }),
      eligibleOwners(tx),
    ]);
    const pageCount = Math.max(1, Math.ceil(total / BULK_ASSIGNMENT_PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = await tx.customer.findMany({
      where,
      select: {
        id: true, code: true, name: true, mobile: true, phone: true, isActive: true,
        crmAssignment: { select: { revision: true, ownerUserId: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * BULK_ASSIGNMENT_PAGE_SIZE,
      take: BULK_ASSIGNMENT_PAGE_SIZE,
    });
    return {
      total,
      page,
      pageCount,
      rows: rows.map((row) => ({
        id: row.id, code: row.code, name: row.name, mobile: row.mobile, phone: row.phone,
        isActive: row.isActive, revision: row.crmAssignment?.revision ?? 0,
      })),
      owners,
    };
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}

export async function writeBulkCustomerAssignment(actor: string, raw: Record<string, unknown>) {
  const input = parseBulkCustomerAssignmentInput(raw);
  try {
    return await prisma.$transaction(async (tx) => {
      await requireAssignmentManager(tx, actor);
      const owner = await tx.user.findFirst({ where: { id: input.ownerUserId, ...ACTIVE_ERP_USER }, select: PERSON_SELECT });
      if (!owner) return fail("کارشناس انتخاب‌شده فعال یا دارای دسترسی ERP نیست.");
      const ownerGrant = await checkPermission({ userId: owner.id, permission: CUSTOMER_VIEW }, tx);
      if (!recipientEligibility(ownerGrant).canOwn) return fail("کارشناس انتخاب‌شده مجوز مشاهده مشتری با محدوده ALL یا OWN ندارد.");

      const ids = input.items.map((item) => item.customerId);
      const rows = await tx.customer.findMany({
        where: { id: { in: ids } },
        select: {
          id: true, name: true, code: true, isActive: true,
          crmAssignment: {
            select: {
              revision: true,
              ownerUserId: true,
              shares: { select: { userId: true, user: { select: PERSON_SELECT } }, orderBy: { userId: "asc" } },
            },
          },
        },
      });
      if (rows.length !== input.items.length) return fail("برخی مشتریان انتخاب‌شده پیدا نشدند؛ فهرست را تازه‌سازی کنید.");
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const item of input.items) {
        const row = byId.get(item.customerId);
        if (!row || !row.isActive) return fail("مشتری غیرفعال یا ناموجود در فهرست توزیع قرار دارد.");
        const current = row.crmAssignment;
        if ((current?.revision ?? 0) !== item.revision || (current?.ownerUserId ?? null) !== null) {
          return fail("وضعیت مسئولیت یکی از مشتریان تغییر کرده است؛ فهرست را تازه‌سازی کنید.");
        }
      }

      // Apply every owner compare-and-set first. Audit rows are written only after
      // all assignment writes succeed; the surrounding transaction still rolls
      // back every mutation if a later share or audit operation fails.
      for (const item of input.items) {
        const row = byId.get(item.customerId)!;
        const current = row.crmAssignment;
        if (current) {
          const updated = await tx.customerCrmAssignment.updateMany({
            where: { customerId: row.id, revision: item.revision, ownerUserId: null },
            data: { ownerUserId: owner.id, revision: { increment: 1 } },
          });
          if (updated.count !== 1) return fail("تخصیص هم‌زمان تغییر کرده است؛ هیچ‌کدام از مشتریان ثبت نشدند.");
        } else {
          await tx.customerCrmAssignment.create({ data: { customerId: row.id, ownerUserId: owner.id, revision: 1 } });
        }
      }

      for (const item of input.items) {
        const row = byId.get(item.customerId)!;
        const current = row.crmAssignment;
        const previousShares = current?.shares ?? [];
        const retainedShares = previousShares.filter((share) => share.userId !== owner.id);
        if (retainedShares.length !== previousShares.length) {
          await tx.customerCrmShare.deleteMany({ where: { customerId: row.id, userId: owner.id } });
        }
        await tx.auditLog.create({
          data: {
            actorUserId: actor,
            action: ASSIGNMENT_EVENT,
            entityType: "Customer",
            entityId: row.id,
            details: {
              reason: input.reason,
              bulk: true,
              previous: { owner: null, shares: previousShares.map((share) => ({ id: share.user.id, name: share.user.fullName })) },
              next: { owner: { id: owner.id, name: owner.fullName }, shares: retainedShares.map((share) => ({ id: share.user.id, name: share.user.fullName })) },
              revision: item.revision + 1,
            },
          },
        });
      }
      return { assigned: input.items.length, ownerUserId: owner.id };
    }, { isolationLevel: "Serializable", timeout: 30000 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && ["P2002", "P2003", "P2034"].includes(String(error.code))) {
      return fail("تداخل هم‌زمان در تخصیص مشتریان؛ هیچ تغییری ثبت نشد. فهرست را تازه‌سازی کنید.");
    }
    throw error;
  }
}
