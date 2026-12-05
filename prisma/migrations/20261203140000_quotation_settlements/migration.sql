CREATE TYPE "QuotationPaymentMethod" AS ENUM ('BANK_TRANSFER', 'CHEQUE');
CREATE TABLE "QuotationFinancialCase" (
  "quotationId" TEXT NOT NULL PRIMARY KEY REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quotationRevision" TIMESTAMP(3) NOT NULL,
  "documentDigest" TEXT NOT NULL CHECK ("documentDigest" ~ '^[0-9a-f]{64}$'),
  "totalAmount" DECIMAL(18,0) NOT NULL CHECK ("totalAmount" > 0),
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "QuotationPaymentEntry" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "quotationId" TEXT NOT NULL REFERENCES "QuotationFinancialCase"("quotationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "method" "QuotationPaymentMethod" NOT NULL,
  "amount" DECIMAL(18,0) NOT NULL CHECK ("amount" > 0),
  "bank" TEXT NOT NULL CHECK (length("bank") BETWEEN 1 AND 100),
  "reference" TEXT NOT NULL CHECK (length("reference") BETWEEN 1 AND 80),
  "branch" TEXT,
  "receivedDate" DATE NOT NULL,
  "dueDate" DATE,
  "note" TEXT NOT NULL,
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "QuotationPaymentEntry_method_check" CHECK (("method" = 'BANK_TRANSFER' AND "dueDate" IS NULL AND "branch" IS NULL) OR ("method" = 'CHEQUE' AND "dueDate" IS NOT NULL AND "branch" IS NOT NULL AND length("branch") > 0))
);
CREATE UNIQUE INDEX "QuotationPaymentEntry_method_bank_reference_key" ON "QuotationPaymentEntry"("method", "bank", "reference");
CREATE INDEX "QuotationPaymentEntry_quotationId_createdAt_idx" ON "QuotationPaymentEntry"("quotationId", "createdAt");
CREATE INDEX "QuotationPaymentEntry_createdById_idx" ON "QuotationPaymentEntry"("createdById");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'quotation_settlement_' || v.action || '_20261203', 'accounting.sales_settlement.' || v.action, v.name, m."id", 'sales_settlement', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('view','مشاهده پرونده مالی پیش‌فاکتور'),('create','ثبت شواهد پرداخت پیش‌فاکتور')) AS v(action,name)
JOIN "Module" m ON m."key"='accounting' ON CONFLICT DO NOTHING;
