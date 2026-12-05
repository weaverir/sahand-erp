BEGIN;
ALTER TYPE "QuotationPaymentStatus" ADD VALUE 'TRANSFERRED';
ALTER TYPE "QuotationPaymentStatus" ADD VALUE 'TRANSFERRED_CLEARED';
ALTER TABLE "QuotationPaymentEntry" ADD COLUMN "sayadId" TEXT, ADD COLUMN "issuerName" TEXT, ADD COLUMN "transferredTo" TEXT, ADD COLUMN "transferredAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "QuotationPaymentEntry_sayadId_key" ON "QuotationPaymentEntry"("sayadId") WHERE "status" <> 'VOIDED';
CREATE INDEX "QuotationPaymentEntry_method_status_dueDate_idx" ON "QuotationPaymentEntry"("method", "status", "dueDate");
ALTER TABLE "QuotationPaymentEntry" ADD CONSTRAINT "QuotationPaymentEntry_cheque_identity_check" CHECK (("sayadId" IS NULL OR "sayadId" ~ '^[0-9]{16}$') AND (("sayadId" IS NULL AND "issuerName" IS NULL AND "transferredTo" IS NULL AND "transferredAt" IS NULL) OR "method" = 'CHEQUE') AND (("transferredTo" IS NULL) = ("transferredAt" IS NULL)));
ALTER TABLE "QuotationPaymentEntry" ADD CONSTRAINT "QuotationPaymentEntry_cheque_transfer_check" CHECK (("status"::text NOT IN ('TRANSFERRED','TRANSFERRED_CLEARED') OR ("method" = 'CHEQUE' AND "transferredTo" IS NOT NULL AND length(trim("transferredTo")) > 0 AND "transferredAt" IS NOT NULL)) AND ("transferredTo" IS NULL OR "status"::text IN ('TRANSFERRED','TRANSFERRED_CLEARED','BOUNCED')));
CREATE TABLE "QuotationChequeImage" (
  "paymentId" TEXT NOT NULL REFERENCES "QuotationPaymentEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "side" TEXT NOT NULL CHECK ("side" IN ('FRONT','BACK')),
  "mime" TEXT NOT NULL CHECK ("mime" IN ('image/jpeg','image/png')),
  "content" BYTEA NOT NULL CHECK (octet_length("content") BETWEEN 12 AND 358400),
  "digest" TEXT NOT NULL CHECK ("digest" ~ '^[0-9a-f]{64}$'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  PRIMARY KEY ("paymentId", "side")
);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'accounting_cheque_' || v.resource || '_' || v.action || '_20261205', 'accounting.' || v.resource || '.' || v.action, v.name, m."id", v.resource, v.action, CURRENT_TIMESTAMP
FROM (VALUES ('cheque','view','مشاهده خزانه چک'),('cheque','transfer','واگذاری و تعیین تکلیف چک واگذارشده'),('cheque','evidence','ثبت مشخصات و تصاویر چک'),('cheque','image_view','مشاهده تصویر چک'),('notification','receive','دریافت اعلان سررسید چک')) AS v(resource,action,name)
JOIN "Module" m ON m."key"='accounting' ON CONFLICT DO NOTHING;
COMMIT;
