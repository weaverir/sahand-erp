import "server-only";
import { prisma } from "@/libs/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { checkPermission } from "@/modules/permissions/access-control";
import {
  CUSTOMER_PAGE_SIZE,
  CUSTOMER_VIEW,
  CustomerDirectoryError,
  combineCustomerWhere,
  customerAccessWhere,
  customerAssignmentFilterWhere,
  customerCanUseAssignmentFilter,
  customerDirectoryCapabilities,
  customerPermissionScopes,
  type CustomerDirectoryQuery,
} from "./customer-directory-policy";

const PURCHASE_STATUSES = ["CONFIRMED", "IN_PRODUCTION", "PARTIALLY_DELIVERED", "DELIVERED", "DISPATCHED"] as const;

export async function readCustomerDirectory(userId: string, query: CustomerDirectoryQuery) {
  return prisma.$transaction(async (tx) => {
    const grant = await checkPermission({ userId, permission: CUSTOMER_VIEW }, tx);
    const scopes = customerPermissionScopes(grant);
    if (scopes.length === 0) {
      throw new CustomerDirectoryError("مجوز مشاهده مشتریان در محدوده معتبر را ندارید.", 403);
    }
    if (!customerCanUseAssignmentFilter(scopes, query.assignment)) {
      throw new CustomerDirectoryError("مشاهده این دسته از مشتریان در محدوده دسترسی شما نیست.", 403);
    }

    const accessWhere = customerAccessWhere(userId, scopes);
    const assignmentWhere = customerAssignmentFilterWhere(userId, query.assignment);
    const searchWhere: Prisma.CustomerWhereInput = query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: "insensitive" } },
            { code: { contains: query.q, mode: "insensitive" } },
            { phone: { contains: query.q } },
            { mobile: { contains: query.q } },
          ],
        }
      : {};
    const statusWhere: Prisma.CustomerWhereInput = query.status === "ALL"
      ? {}
      : { isActive: query.status === "ACTIVE" };

    const classificationParts: Prisma.CustomerWhereInput[] = [];
    if (query.customerType === "UNSPECIFIED") {
      classificationParts.push({ OR: [
        { crmClassification: { is: null } },
        { crmClassification: { is: { customerType: "UNSPECIFIED" } } },
      ] });
    } else if (query.customerType) {
      classificationParts.push({ crmClassification: { is: { customerType: query.customerType } } });
    }
    if (query.categoryId) classificationParts.push({ crmClassification: { is: { categoryId: query.categoryId } } });
    if (query.tagId) classificationParts.push({ crmClassification: { is: { tags: { some: { tagId: query.tagId } } } } });

    let dormancyWhere: Prisma.CustomerWhereInput = {};
    if (query.noPurchaseDays) {
      const orderGrant = await checkPermission({ userId, permission: "sales.sales_order.view" }, tx);
      if (!orderGrant.allowed || !orderGrant.scopes.includes("ALL")) {
        throw new CustomerDirectoryError("برای فیلتر مشتریان بدون سفارش اخیر به مجوز سراسری مشاهده سفارش‌ها نیاز دارید.", 403);
      }
      const cutoff = new Date(Date.now() - query.noPurchaseDays * 24 * 60 * 60 * 1000);
      dormancyWhere = {
        salesOrders: {
          none: {
            status: { in: [...PURCHASE_STATUSES] },
            orderDate: { gte: cutoff },
          },
        },
      };
    }

    const visibleWhere = combineCustomerWhere(accessWhere, assignmentWhere);
    const matchingWhere = combineCustomerWhere(visibleWhere, statusWhere, searchWhere, ...classificationParts, dormancyWhere) as Prisma.CustomerWhereInput;
    const activeWhere = combineCustomerWhere(accessWhere, { isActive: true }) as Prisma.CustomerWhereInput;
    const inactiveWhere = combineCustomerWhere(accessWhere, { isActive: false }) as Prisma.CustomerWhereInput;

    const [active, inactive, matching] = await Promise.all([
      tx.customer.count({ where: activeWhere }),
      tx.customer.count({ where: inactiveWhere }),
      tx.customer.count({ where: matchingWhere }),
    ]);
    const pageCount = Math.max(1, Math.ceil(matching / CUSTOMER_PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const rows = await tx.customer.findMany({
      where: matchingWhere,
      select: {
        id: true,
        code: true,
        name: true,
        phone: true,
        mobile: true,
        isActive: true,
        crmClassification: {
          select: {
            customerType: true,
            category: { select: { id: true, name: true, colorKey: true, isActive: true } },
            tags: { select: { tag: { select: { id: true, name: true, colorKey: true, isActive: true } } }, orderBy: { tagId: "asc" } },
          },
        },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * CUSTOMER_PAGE_SIZE,
      take: CUSTOMER_PAGE_SIZE,
    });

    return {
      active,
      inactive,
      matching,
      pageCount,
      page,
      rows,
      capabilities: customerDirectoryCapabilities(scopes),
    };
  }, { isolationLevel: "RepeatableRead", timeout: 15000 });
}
