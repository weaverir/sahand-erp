import "server-only";
import { prisma } from "@/libs/prisma";
import type { SupplierFilters, SupplierWrite } from "./supplier-policy";

export class SupplierServiceError extends Error {
  constructor(message: string, public readonly statusCode = 422) {
    super(message);
    this.name = "SupplierServiceError";
  }
}
const isPrismaCode = (error: unknown, code: string) =>
  typeof error === "object" && error !== null && "code" in error && error.code === code;
const selectSupplier = {
  id: true, code: true, name: true, nationalId: true, phone: true,
  email: true, address: true, isActive: true, createdAt: true, updatedAt: true,
} as const;
const serializable = { isolationLevel: "Serializable" as const, timeout: 12000 };
const serialize = <T extends { createdAt: Date; updatedAt: Date }>(supplier: T) => ({
  ...supplier, createdAt: supplier.createdAt.toISOString(), updatedAt: supplier.updatedAt.toISOString(),
});

export async function listSuppliers(filters: SupplierFilters) {
  const where = {
    ...(filters.status === "all" ? {} : { isActive: filters.status === "active" }),
    ...(filters.search ? {
      OR: [
        { code: { contains: filters.search, mode: "insensitive" as const } },
        { name: { contains: filters.search, mode: "insensitive" as const } },
      ],
    } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.supplier.count({ where }),
    prisma.supplier.findMany({
      where, select: selectSupplier,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (filters.page - 1) * 20, take: 20,
    }),
  ], { isolationLevel: "RepeatableRead" });
  return { suppliers: rows.map(serialize), page: filters.page, pageSize: 20, total };
}

export async function createSupplier(input: SupplierWrite, actorUserId: string) {
  if (!input.code || !input.name) throw new SupplierServiceError("کد و نام تأمین‌کننده الزامی است.", 400);
  try {
    return await prisma.$transaction(async tx => {
      const duplicate = await tx.supplier.findFirst({
        where: { code: { equals: input.code!, mode: "insensitive" } }, select: { id: true },
      });
      if (duplicate) throw new SupplierServiceError("کد تأمین‌کننده قبلاً استفاده شده است.", 409);
      const supplier = await tx.supplier.create({
        data: {
          code: input.code!, name: input.name!, nationalId: input.nationalId ?? null,
          phone: input.phone ?? null, email: input.email ?? null, address: input.address ?? null,
          isActive: true,
        },
        select: selectSupplier,
      });
      await tx.auditLog.create({
        data: { actorUserId, entityType: "Supplier", entityId: supplier.id,
          action: "SUPPLIER_CREATED", details: { code: supplier.code, name: supplier.name } },
      });
      return serialize(supplier);
    }, serializable);
  } catch (error) {
    if (isPrismaCode(error, "P2002")) throw new SupplierServiceError("کد تأمین‌کننده تکراری است.", 409);
    if (isPrismaCode(error, "P2034")) throw new SupplierServiceError("تداخل هم‌زمان؛ دوباره تلاش کنید.", 409);
    throw error;
  }
}

export async function updateSupplier(
  id: string, patch: SupplierWrite, expectedUpdatedAt: string, actorUserId: string,
) {
  if (!/^[\w-]{5,128}$/.test(id)) throw new SupplierServiceError("شناسه تأمین‌کننده نامعتبر است.", 400);
  const stamp = new Date(expectedUpdatedAt);
  if (!expectedUpdatedAt || !Number.isFinite(stamp.getTime()) || stamp.toISOString() !== expectedUpdatedAt) {
    throw new SupplierServiceError("نسخه اطلاعات تأمین‌کننده معتبر نیست.", 400);
  }
  try {
    return await prisma.$transaction(async tx => {
      const current = await tx.supplier.findUnique({ where: { id }, select: selectSupplier });
      if (!current) throw new SupplierServiceError("تأمین‌کننده پیدا نشد.", 404);
      if (current.updatedAt.getTime() !== stamp.getTime()) {
        throw new SupplierServiceError("اطلاعات توسط کاربر دیگری تغییر کرده است؛ صفحه را تازه‌سازی کنید.", 409);
      }
      const changesIdentity =
        (patch.code !== undefined && patch.code !== current.code) ||
        (patch.name !== undefined && patch.name !== current.name) ||
        (patch.nationalId !== undefined && patch.nationalId !== current.nationalId);
      if (changesIdentity) {
        const linked = await tx.goodsReceipt.count({ where: { supplierId: id } });
        if (linked > 0) throw new SupplierServiceError("برای حفظ سابقه رسیدها، کد، نام و شناسه ملی تأمین‌کننده دارای رسید قابل تغییر نیست.", 409);
      }
      if (patch.isActive === false && current.isActive) {
        const drafts = await tx.goodsReceipt.count({ where: { supplierId: id, status: "DRAFT" } });
        if (drafts > 0) throw new SupplierServiceError("تأمین‌کننده دارای رسید پیش‌نویس است؛ ابتدا وضعیت رسیدها را تعیین کنید.", 409);
      }
      if (patch.code !== undefined && patch.code !== current.code) {
        const other = await tx.supplier.findFirst({
          where: { id: { not: id }, code: { equals: patch.code, mode: "insensitive" } },
          select: { id: true },
        });
        if (other) throw new SupplierServiceError("کد تأمین‌کننده قبلاً استفاده شده است.", 409);
      }
      const changed = await tx.supplier.updateMany({ where: { id, updatedAt: stamp }, data: patch });
      if (changed.count !== 1) throw new SupplierServiceError("نسخه اطلاعات تغییر کرده است؛ تازه‌سازی کنید.", 409);
      const supplier = await tx.supplier.findUniqueOrThrow({ where: { id }, select: selectSupplier });
      await tx.auditLog.create({ data: {
        actorUserId, entityType: "Supplier", entityId: id, action: "SUPPLIER_UPDATED",
        details: { fields: Object.keys(patch), wasActive: current.isActive, isActive: supplier.isActive },
      } });
      return serialize(supplier);
    }, serializable);
  } catch (error) {
    if (isPrismaCode(error, "P2002")) throw new SupplierServiceError("کد تأمین‌کننده تکراری است.", 409);
    if (isPrismaCode(error, "P2034")) throw new SupplierServiceError("تداخل هم‌زمان؛ صفحه را تازه‌سازی و دوباره تلاش کنید.", 409);
    throw error;
  }
}
