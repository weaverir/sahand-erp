import 'server-only';
import { prisma } from '@/libs/prisma';
import { DeskError } from './order-policy';
import { requireCrmActor } from './crm-integration-service';
import type { CrmCatalogQuery } from './crm-catalog-policy';

export async function readCrmCatalog(actor: string, query: CrmCatalogQuery) {
  return prisma.$transaction(async tx => {
    // Same active ERP account and global view/create grants as order intake.
    await requireCrmActor(tx, actor, true);
    if (query.kind === 'customer') {
      const customer = await tx.customer.findUnique({ where: { code: query.code }, select: { code: true, isActive: true } });
      if (!customer?.isActive) throw new DeskError('CRM customer unavailable.', 404);
      // No names, contact information, customer IDs or customer listing.
      return { kind: 'customer' as const, code: customer.code, eligible: true as const };
    }
    const rows = await tx.item.findMany({
      where: { isActive: true, itemType: 'FINISHED_GOOD', ...(query.after === null ? {} : { sku: { gt: query.after } }) },
      select: { sku: true, name: true, baseUnit: true },
      orderBy: { sku: 'asc' }, take: query.limit + 1,
    });
    const products = rows.slice(0, query.limit).map(row => ({ sku: row.sku, name: row.name, unit: row.baseUnit }));
    return { kind: 'products' as const, products, nextAfter: rows.length > query.limit ? products[products.length - 1].sku : null };
  }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
}
