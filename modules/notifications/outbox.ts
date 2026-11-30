import 'server-only';
import { prisma } from '@/libs/prisma';

// Only committed evidence is copied. No source record is updated, and this
// transaction is independent of the business transaction. No timestamp cursor:
// a late commit after the cutover is picked up by the next anti-join scan.
export async function collectNotificationOutbox(): Promise<bigint> {
  return prisma.$transaction(async tx => {
    const [lock] = await tx.$queryRaw<{locked:boolean}[]>`SELECT pg_try_advisory_xact_lock(718290, 91) AS locked`;
    if (lock?.locked) {
      await tx.$executeRaw`
        WITH cutover AS (SELECT "startedAt" AS at FROM "NotificationOutboxState" WHERE id=1),
        candidates AS (
          (SELECT 'LETTER' AS source, h.id AS "sourceId", h."createdAt" AS "occurredAt"
           FROM "CorrespondenceHistory" h CROSS JOIN cutover c
           WHERE h."createdAt">=c.at AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='LETTER' AND o."sourceId"=h.id)
           ORDER BY h."createdAt",h.id LIMIT 100)
          UNION ALL
          (SELECT 'TASK', h.id, h."createdAt" FROM "OfficeTaskEvent" h CROSS JOIN cutover c
           WHERE h."createdAt">=c.at AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='TASK' AND o."sourceId"=h.id)
           ORDER BY h."createdAt",h.id LIMIT 100)
          UNION ALL
          (SELECT 'LEAVE_SUBMITTED', h.id, h."submittedAt" FROM "LeaveRequest" h CROSS JOIN cutover c
           WHERE h."submittedAt">=c.at AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='LEAVE_SUBMITTED' AND o."sourceId"=h.id)
           ORDER BY h."submittedAt",h.id LIMIT 100)
          UNION ALL
          (SELECT 'LEAVE_DECIDED', h.id, h."decidedAt" FROM "LeaveApprovalStep" h CROSS JOIN cutover c
           WHERE h."decidedAt">=c.at AND h.decision IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='LEAVE_DECIDED' AND o."sourceId"=h.id)
           ORDER BY h."decidedAt",h.id LIMIT 100)
          UNION ALL
          (SELECT 'LEAVE_CANCELLED', h.id, h."cancelledAt" FROM "LeaveRequest" h CROSS JOIN cutover c
           WHERE h."cancelledAt">=c.at AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='LEAVE_CANCELLED' AND o."sourceId"=h.id)
           ORDER BY h."cancelledAt",h.id LIMIT 100)
          UNION ALL
          (SELECT 'AUDIT', h.id, h."createdAt" FROM "AuditLog" h CROSS JOIN cutover c
           WHERE h."createdAt">=c.at AND (
             (h."entityType"='SalesOrder' AND h.action IN ('SALES_INTAKE_CREATE','SALES_APPROVE','SALES_REJECT','PROPOSE','RETURN','SALES_PRODUCTION_RELEASED','WAREHOUSE_ORDER_DISPATCHED')) OR
             (h."entityType"='ExceptionalShift' AND h.action IN ('APPROVE','CANCEL')) OR
             (h."entityType"='WarehousePurchaseRequest' AND h.action IN ('PURCHASE_REQUEST_CREATE','PURCHASE_REQUEST_APPROVE','PURCHASE_REQUEST_REJECT','PURCHASE_REQUEST_CANCEL'))
           ) AND NOT EXISTS (SELECT 1 FROM "NotificationOutbox" o WHERE o.source='AUDIT' AND o."sourceId"=h.id)
           ORDER BY h."createdAt",h.id LIMIT 100)
        )
        INSERT INTO "NotificationOutbox" (source,"sourceId","occurredAt")
        SELECT source,"sourceId","occurredAt" FROM candidates
        ON CONFLICT (source,"sourceId") DO NOTHING`;
    }
    const [row] = await tx.$queryRaw<{sequence:bigint}[]>`SELECT COALESCE(MAX("sequence"),0)::bigint AS sequence FROM "NotificationOutbox"`;
    if (typeof row?.sequence !== 'bigint') throw new Error('Invalid outbox watermark');
    return row.sequence;
  }, {isolationLevel:'ReadCommitted',maxWait:1000,timeout:4000});
}
