BEGIN;
CREATE TYPE "QuotationPaymentStatus" AS ENUM ('REGISTERED', 'CLEARED', 'BOUNCED', 'VOIDED');
ALTER TABLE "QuotationPaymentEntry" ADD COLUMN "status" "QuotationPaymentStatus" NOT NULL DEFAULT 'REGISTERED';
ALTER TABLE "QuotationPaymentEntry" ADD CONSTRAINT "QuotationPaymentEntry_status_method_check" CHECK ("status" <> 'BOUNCED' OR "method" = 'CHEQUE');
ALTER TABLE "QuotationFinancialCase" ADD COLUMN "decisionCount" INTEGER NOT NULL DEFAULT 0 CHECK ("decisionCount" >= 0), ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "approvedById" TEXT, ADD COLUMN "approvalNote" TEXT;
ALTER TABLE "QuotationFinancialCase" ADD CONSTRAINT "QuotationFinancialCase_approval_check" CHECK (("approvedAt" IS NULL AND "approvedById" IS NULL AND "approvalNote" IS NULL) OR ("approvedAt" IS NOT NULL AND "approvedById" IS NOT NULL AND "approvalNote" IS NOT NULL AND length("approvalNote") > 0));
-- Keep uniqueness for every non-voided entry; permit correcting a voided entry with the same reference.
CREATE UNIQUE INDEX "QuotationPaymentEntry_active_reference_key" ON "QuotationPaymentEntry"("method", "bank", "reference") WHERE "status" <> 'VOIDED';
DROP INDEX "QuotationPaymentEntry_method_bank_reference_key";
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'quotation_settlement_' || v.action || '_20261203', 'accounting.sales_settlement.' || v.action, v.name, m."id", 'sales_settlement', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('update','تعیین وضعیت و اصلاح ثبت پرداخت'),('approve','تأیید شرایط مالی پیش‌فاکتور')) AS v(action,name)
JOIN "Module" m ON m."key"='accounting' ON CONFLICT DO NOTHING;
COMMIT;
