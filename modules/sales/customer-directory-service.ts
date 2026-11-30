import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import { CUSTOMER_PAGE_SIZE, CUSTOMER_VIEW, CustomerDirectoryError, type CustomerDirectoryQuery } from "./customer-directory-policy";

export async function readCustomerDirectory(userId: string, query: CustomerDirectoryQuery) {
  return prisma.$transaction(async tx => {
    const grant = await checkPermission({ userId, permission: CUSTOMER_VIEW }, tx);
    if (!grant.allowed || !grant.scopes.includes("ALL")) {
      throw new CustomerDirectoryError("مشاهده بانک مشتریان به مجوز سراسری نیاز دارد.", 403);
    }
    const where: Prisma.CustomerWhereInput = {
      ...(query.status === "ALL" ? {} : { isActive: query.status === "ACTIVE" }),
      ...(query.q ? { OR: [
        { name: { contains: query.q, mode: "insensitive" } },
        { code: { contains: query.q, mode: "insensitive" } },
        { phone: { contains: query.q } },
        { mobile: { contains: query.q } },
      ] } : {}),
    };
    const [active, inactive, matching] = await Promise.all([
      tx.customer.count({ where: { isActive: true } }),
      tx.customer.count({ where: { isActive: false } }),
      tx.customer.count({ where }),
    ]);
    const pageCount = Math.max(1, Math.ceil(matching / CUSTOMER_PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = await tx.customer.findMany({
      where,
      select: { id: true, code: true, name: true, phone: true, mobile: true, isActive: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * CUSTOMER_PAGE_SIZE,
      take: CUSTOMER_PAGE_SIZE,
    });
    return { active, inactive, matching, pageCount, page, rows };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
