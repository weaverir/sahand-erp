BEGIN;
CREATE TABLE "SalesFinalInvoice" (
  "quotationId" TEXT PRIMARY KEY REFERENCES "Quotation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "invoiceNumber" TEXT NOT NULL UNIQUE,
  "quotationRevision" TIMESTAMP(3) NOT NULL,
  "documentDigest" TEXT NOT NULL CHECK ("documentDigest" ~ '^[0-9a-f]{64}$'),
  "snapshotJson" TEXT NOT NULL,
  "totalAmount" DECIMAL(18,0) NOT NULL CHECK ("totalAmount" > 0),
  "settlementVersion" INTEGER NOT NULL CHECK ("settlementVersion" > 0),
  "financialApprovedAt" TIMESTAMP(3) NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL CHECK ("issuedAt" >= "financialApprovedAt"),
  "issuedById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "SalesFinalInvoice_issuedAt_idx" ON "SalesFinalInvoice"("issuedAt");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action","createdAt")
SELECT 'sales_final_invoice_approve_20261203','sales.final_invoice.approve','صدور فاکتور نهایی فروش',"id",'final_invoice','approve',CURRENT_TIMESTAMP FROM "Module" WHERE "key"='sales' ON CONFLICT DO NOTHING;
COMMIT;
