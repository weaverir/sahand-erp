import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import {
  CUSTOMER_VIEW,
  CustomerDirectoryError,
  combineCustomerWhere,
  customerAccessWhere,
  customerPermissionScopes,
  intersectCustomerScopes,
  type CustomerScope,
} from "./customer-directory-policy";
import { validCustomerId } from "./customer-profile-policy";
import {
  CUSTOMER_CLASSIFICATION_EVENT,
  CUSTOMER_CLASSIFICATION_MANAGE,
  CUSTOMER_CLASSIFY,
  CUSTOMER_CATEGORY_CREATED,
  CUSTOMER_CATEGORY_UPDATED,
  CUSTOMER_TAG_CREATED,
  CUSTOMER_TAG_UPDATED,
  customerClassificationChanged,
  parseCustomerCatalogInput,
  parseCustomerClassificationInput,
} from "./customer-classification-policy";

const fail = (message: string, statusCode = 409): never => { throw new CustomerDirectoryError(message, statusCode); };
const serial = { isolationLevel: "Serializable" as const, timeout: 30000 };
const repeatable = { isolationLevel: "RepeatableRead" as const, timeout: 20000 };

async function grant(tx: Prisma.TransactionClient, actor: string, permission: string) {
  return checkPermission({ userId: actor, permission }, tx);
}

async function requireReadableScopes(tx: Prisma.TransactionClient, actor: string): Promise<CustomerScope[]> {
  const scopes = customerPermissionScopes(await grant(tx, actor, CUSTOMER_VIEW));
  if (scopes.length === 0) fail("مجوز مشاهده مشتریان در محدوده معتبر را ندارید.", 403);
  return scopes;
}

async function requireClassificationScopes(tx: Prisma.TransactionClient, actor: string, viewScopes: readonly CustomerScope[]) {
  const scopes = customerPermissionScopes(await grant(tx, actor, CUSTOMER_CLASSIFY));
  const effective = intersectCustomerScopes(viewScopes, scopes);
  if (effective.length === 0) fail("مجوز دسته‌بندی مشتری در محدوده دسترسی شما وجود ندارد.", 403);
  return effective;
}

async function requireCatalogManager(tx: Prisma.TransactionClient, actor: string) {
  const permission = await grant(tx, actor, CUSTOMER_CLASSIFICATION_MANAGE);
  if (!permission.allowed || !permission.scopes.includes("ALL")) fail("برای مدیریت فهرست دسته‌بندی‌ها و برچسب‌ها به مجوز سراسری نیاز دارید.", 403);
}

const classificationSelect = {
  customerType: true,
  categoryId: true,
  revision: true,
  category: { select: { id: true, name: true, colorKey: true, isActive: true } },
  tags: { select: { tagId: true, tag: { select: { id: true, name: true, colorKey: true, isActive: true } } }, orderBy: { tagId: "asc" } },
} satisfies Prisma.CustomerCrmClassificationSelect;

export async function customerClassificationCatalogAllowed(actor: string) {
  return prisma.$transaction(async (tx) => {
    const permission = await grant(tx, actor, CUSTOMER_CLASSIFICATION_MANAGE);
    return permission.allowed && permission.scopes.includes("ALL");
  }, repeatable);
}

export async function readCustomerClassificationOptions(actor: string) {
  return prisma.$transaction(async (tx) => {
    await requireReadableScopes(tx, actor);
    const [categories, tags, manage, orderGrant] = await Promise.all([
      tx.customerCrmCategory.findMany({ where: { isActive: true }, select: { id: true, name: true, colorKey: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      tx.customerCrmTag.findMany({ where: { isActive: true }, select: { id: true, name: true, colorKey: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      grant(tx, actor, CUSTOMER_CLASSIFICATION_MANAGE),
      grant(tx, actor, "sales.sales_order.view"),
    ]);
    return {
      categories,
      tags,
      canManageCatalog: manage.allowed && manage.scopes.includes("ALL"),
      canUseDormancy: orderGrant.allowed && orderGrant.scopes.includes("ALL"),
    };
  }, repeatable);
}

export async function readCustomerClassification(actor: string, rawId: string) {
  return prisma.$transaction(async (tx) => {
    const id = validCustomerId(rawId);
    const viewScopes = await requireReadableScopes(tx, actor);
    const customer = await tx.customer.findFirst({
      where: combineCustomerWhere({ id }, customerAccessWhere(actor, viewScopes)) as Prisma.CustomerWhereInput,
      select: { id: true, code: true, name: true, isActive: true, crmClassification: { select: classificationSelect } },
    });
    if (!customer) return fail("مشتری پیدا نشد یا در محدوده دسترسی شما نیست.", 404);

    const classifyScopes = customerPermissionScopes(await grant(tx, actor, CUSTOMER_CLASSIFY));
    const effective = intersectCustomerScopes(viewScopes, classifyScopes);
    const canEdit = effective.length > 0 && Boolean(await tx.customer.findFirst({
      where: combineCustomerWhere({ id }, customerAccessWhere(actor, effective)) as Prisma.CustomerWhereInput,
      select: { id: true },
    }));

    const current = customer.crmClassification;
    const currentTagIds = current?.tags.map((entry) => entry.tagId) ?? [];
    const [categories, tags] = canEdit ? await Promise.all([
      tx.customerCrmCategory.findMany({ where: { OR: [{ isActive: true }, ...(current?.categoryId ? [{ id: current.categoryId }] : [])] }, select: { id: true, name: true, colorKey: true, isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      tx.customerCrmTag.findMany({ where: { OR: [{ isActive: true }, ...(currentTagIds.length ? [{ id: { in: currentTagIds } }] : [])] }, select: { id: true, name: true, colorKey: true, isActive: true }, orderBy: [{ name: "asc" }, { id: "asc" }] }),
    ]) : [current?.category ? [current.category] : [], current?.tags.map((entry) => entry.tag) ?? []];

    return {
      customer: { id: customer.id, code: customer.code, name: customer.name, isActive: customer.isActive },
      revision: current?.revision ?? 0,
      customerType: current?.customerType ?? "UNSPECIFIED",
      categoryId: current?.categoryId ?? null,
      category: current?.category ?? null,
      tagIds: currentTagIds,
      assignedTags: current?.tags.map((entry) => entry.tag) ?? [],
      categories,
      tags,
      canEdit,
    };
  }, repeatable);
}

export async function writeCustomerClassification(actor: string, rawId: string, raw: Record<string, unknown>) {
  const id = validCustomerId(rawId);
  const input = parseCustomerClassificationInput(raw);
  try {
    return await prisma.$transaction(async (tx) => {
      const viewScopes = await requireReadableScopes(tx, actor);
      const effective = await requireClassificationScopes(tx, actor, viewScopes);
      const customer = await tx.customer.findFirst({
        where: combineCustomerWhere({ id }, customerAccessWhere(actor, effective)) as Prisma.CustomerWhereInput,
        select: { id: true, name: true, code: true, crmClassification: { select: classificationSelect } },
      });
      if (!customer) return fail("مشتری پیدا نشد یا اجازه دسته‌بندی آن را ندارید.", 404);
      const current = customer.crmClassification;
      const currentRevision = current?.revision ?? 0;
      if (currentRevision !== input.revision) return fail("دسته‌بندی مشتری تغییر کرده است؛ صفحه را تازه‌سازی کنید.");
      const currentTagIds = current?.tags.map((entry) => entry.tagId).sort() ?? [];
      const prior = { customerType: current?.customerType ?? "UNSPECIFIED" as const, categoryId: current?.categoryId ?? null, tagIds: currentTagIds };
      if (!customerClassificationChanged(prior, input)) return { changed: false, revision: currentRevision };

      if (input.categoryId && input.categoryId !== (current?.categoryId ?? null)) {
        const category = await tx.customerCrmCategory.findFirst({ where: { id: input.categoryId, isActive: true }, select: { id: true } });
        if (!category) return fail("دسته انتخاب‌شده فعال یا معتبر نیست.");
      }
      const addedTags = input.tagIds.filter((tagId) => !currentTagIds.includes(tagId));
      if (addedTags.length) {
        const activeTags = await tx.customerCrmTag.findMany({ where: { id: { in: addedTags }, isActive: true }, select: { id: true } });
        if (activeTags.length !== addedTags.length) return fail("یکی از برچسب‌های جدید غیرفعال یا نامعتبر است.");
      }

      if (!current && input.customerType === "UNSPECIFIED" && input.categoryId === null && input.tagIds.length === 0) {
        return { changed: false, revision: 0 };
      }

      const nextRevision = currentRevision + 1;
      if (current) {
        const updated = await tx.customerCrmClassification.updateMany({
          where: { customerId: id, revision: input.revision },
          data: { customerType: input.customerType, categoryId: input.categoryId, revision: { increment: 1 } },
        });
        if (updated.count !== 1) return fail("دسته‌بندی مشتری هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.");
      } else {
        await tx.customerCrmClassification.create({ data: { customerId: id, customerType: input.customerType, categoryId: input.categoryId, revision: 1 } });
      }

      const removedTags = currentTagIds.filter((tagId) => !input.tagIds.includes(tagId));
      if (removedTags.length) await tx.customerCrmTagAssignment.deleteMany({ where: { customerId: id, tagId: { in: removedTags } } });
      if (addedTags.length) await tx.customerCrmTagAssignment.createMany({ data: addedTags.map((tagId) => ({ customerId: id, tagId })) });

      await tx.auditLog.create({ data: {
        actorUserId: actor,
        action: CUSTOMER_CLASSIFICATION_EVENT,
        entityType: "Customer",
        entityId: id,
        details: {
          reason: input.reason,
          previous: prior,
          next: { customerType: input.customerType, categoryId: input.categoryId, tagIds: input.tagIds },
          revision: nextRevision,
        },
      } });
      return { changed: true, revision: nextRevision };
    }, serial);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && ["P2002", "P2003", "P2034"].includes(String(error.code))) {
      return fail("تداخل هم‌زمان یا تغییر وضعیت دسته‌بندی؛ صفحه را تازه‌سازی کنید.");
    }
    throw error;
  }
}

export async function readCustomerClassificationCatalog(actor: string) {
  return prisma.$transaction(async (tx) => {
    await requireCatalogManager(tx, actor);
    const [categories, tags] = await Promise.all([
      tx.customerCrmCategory.findMany({ include: { _count: { select: { classifications: true } } }, orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }] }),
      tx.customerCrmTag.findMany({ include: { _count: { select: { assignments: true } } }, orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }] }),
    ]);
    return { categories, tags };
  }, repeatable);
}

async function assertUniqueCatalogName(tx: Prisma.TransactionClient, kind: "category" | "tag", normalizedName: string, id?: string) {
  const where = { normalizedName, ...(id ? { id: { not: id } } : {}) };
  const duplicate = kind === "category"
    ? await tx.customerCrmCategory.findFirst({ where, select: { id: true } })
    : await tx.customerCrmTag.findFirst({ where, select: { id: true } });
  if (duplicate) return fail("این نام قبلاً در فهرست ثبت شده است.");
}

export async function saveCustomerCategory(actor: string, raw: Record<string, unknown>, rawId?: string) {
  const id = rawId ? validCustomerId(rawId) : undefined;
  const input = parseCustomerCatalogInput(raw, id ? "update" : "create");
  try {
    return await prisma.$transaction(async (tx) => {
      await requireCatalogManager(tx, actor);
      await assertUniqueCatalogName(tx, "category", input.normalizedName, id);
      if (!id) {
        const row = await tx.customerCrmCategory.create({ data: { name: input.name, normalizedName: input.normalizedName, description: input.description, colorKey: input.colorKey } });
        await tx.auditLog.create({ data: { actorUserId: actor, action: CUSTOMER_CATEGORY_CREATED, entityType: "CustomerCrmCategory", entityId: row.id, details: { name: row.name, colorKey: row.colorKey } } });
        return { id: row.id, changed: true };
      }
      const current = await tx.customerCrmCategory.findUnique({ where: { id }, select: { id: true, updatedAt: true } });
      if (!current) return fail("دسته‌بندی پیدا نشد.", 404);
      if (current.updatedAt.getTime() !== input.updatedAt?.getTime()) return fail("دسته‌بندی تغییر کرده است؛ صفحه را تازه کنید.");
      const updated = await tx.customerCrmCategory.updateMany({ where: { id, updatedAt: input.updatedAt }, data: { name: input.name, normalizedName: input.normalizedName, description: input.description, colorKey: input.colorKey, isActive: input.isActive } });
      if (updated.count !== 1) return fail("دسته‌بندی هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.");
      await tx.auditLog.create({ data: { actorUserId: actor, action: CUSTOMER_CATEGORY_UPDATED, entityType: "CustomerCrmCategory", entityId: id, details: { name: input.name, colorKey: input.colorKey, isActive: input.isActive } } });
      return { id, changed: true };
    }, serial);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && ["P2002", "P2034"].includes(String(error.code))) return fail("نام تکراری یا تداخل هم‌زمان؛ فهرست را تازه‌سازی کنید.");
    throw error;
  }
}

export async function saveCustomerTag(actor: string, raw: Record<string, unknown>, rawId?: string) {
  const id = rawId ? validCustomerId(rawId) : undefined;
  const input = parseCustomerCatalogInput(raw, id ? "update" : "create");
  try {
    return await prisma.$transaction(async (tx) => {
      await requireCatalogManager(tx, actor);
      await assertUniqueCatalogName(tx, "tag", input.normalizedName, id);
      if (!id) {
        const row = await tx.customerCrmTag.create({ data: { name: input.name, normalizedName: input.normalizedName, description: input.description, colorKey: input.colorKey } });
        await tx.auditLog.create({ data: { actorUserId: actor, action: CUSTOMER_TAG_CREATED, entityType: "CustomerCrmTag", entityId: row.id, details: { name: row.name, colorKey: row.colorKey } } });
        return { id: row.id, changed: true };
      }
      const current = await tx.customerCrmTag.findUnique({ where: { id }, select: { id: true, updatedAt: true } });
      if (!current) return fail("برچسب پیدا نشد.", 404);
      if (current.updatedAt.getTime() !== input.updatedAt?.getTime()) return fail("برچسب تغییر کرده است؛ صفحه را تازه کنید.");
      const updated = await tx.customerCrmTag.updateMany({ where: { id, updatedAt: input.updatedAt }, data: { name: input.name, normalizedName: input.normalizedName, description: input.description, colorKey: input.colorKey, isActive: input.isActive } });
      if (updated.count !== 1) return fail("برچسب هم‌زمان تغییر کرده است؛ صفحه را تازه کنید.");
      await tx.auditLog.create({ data: { actorUserId: actor, action: CUSTOMER_TAG_UPDATED, entityType: "CustomerCrmTag", entityId: id, details: { name: input.name, colorKey: input.colorKey, isActive: input.isActive } } });
      return { id, changed: true };
    }, serial);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && ["P2002", "P2034"].includes(String(error.code))) return fail("نام تکراری یا تداخل هم‌زمان؛ فهرست را تازه‌سازی کنید.");
    throw error;
  }
}
