-- Additive only. Book balances are never altered by measuring physical stock.
CREATE TYPE "StockMeasurementStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TABLE "StockMeasurement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "stockBalanceId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "unit" "UnitOfMeasure" NOT NULL,
  "status" "StockMeasurementStatus" NOT NULL DEFAULT 'PENDING',
  "measuredQuantity" DECIMAL(18,4) NOT NULL,
  "ledgerAtMeasurement" DECIMAL(18,4) NOT NULL,
  "balanceUpdatedAt" TIMESTAMP(3) NOT NULL,
  "verifiedRemaining" DECIMAL(18,4),
  "unverifiedBookQuantity" DECIMAL(18,4),
  "method" TEXT NOT NULL,
  "instrumentCode" TEXT NOT NULL,
  "evidenceReference" TEXT NOT NULL,
  "notes" TEXT,
  "reviewNote" TEXT,
  "measuredByUserId" TEXT NOT NULL,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StockMeasurement_positive_check" CHECK ("measuredQuantity">0),
  CONSTRAINT "StockMeasurement_approved_check" CHECK (
    ("status"='APPROVED' AND "verifiedRemaining" IS NOT NULL AND "unverifiedBookQuantity" IS NOT NULL AND "verifiedRemaining">=0 AND "unverifiedBookQuantity">=0 AND "reviewedByUserId" IS NOT NULL AND "reviewedAt" IS NOT NULL)
    OR ("status"<>'APPROVED' AND "verifiedRemaining" IS NULL AND "unverifiedBookQuantity" IS NULL)
  ),
  CONSTRAINT "StockMeasurement_balance_fkey" FOREIGN KEY ("stockBalanceId") REFERENCES "StockBalance"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMeasurement_item_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMeasurement_batch_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "StockMeasurement_stockBalanceId_status_idx" ON "StockMeasurement"("stockBalanceId", "status");
CREATE INDEX "StockMeasurement_itemId_batchId_createdAt_idx" ON "StockMeasurement"("itemId", "batchId", "createdAt");
-- Prevent parallel pending requests or multiple approved certificates for the same physical balance.
-- Rejected records are retained for audit and a new request can follow a rejection.
CREATE UNIQUE INDEX "StockMeasurement_open_balance_key" ON "StockMeasurement"("stockBalanceId") WHERE "status" IN ('PENDING','APPROVED');
