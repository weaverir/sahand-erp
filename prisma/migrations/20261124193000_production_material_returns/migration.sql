-- Stage 17. Additive and append-only material return custody.
-- Only receiving writes stock: each returned line gets a NEW quarantined Batch.
CREATE TYPE "ProductionMaterialReturnStatus" AS ENUM ('REQUESTED','RECEIVED','REJECTED');
CREATE TABLE "ProductionMaterialReturn" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "qrCode" TEXT NOT NULL,
  "kitId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "status" "ProductionMaterialReturnStatus" NOT NULL DEFAULT 'REQUESTED',
  "destinationLocationId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "receivedByUserId" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "requestNote" TEXT NOT NULL,
  CONSTRAINT "ProductionMaterialReturn_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "ProductionMaterialReturn_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "MaterialIssueKit"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturn_destinationLocationId_fkey" FOREIGN KEY ("destinationLocationId") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturn_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturn_receivedByUserId_fkey" FOREIGN KEY ("receivedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionMaterialReturn_qrCode_key" ON "ProductionMaterialReturn"("qrCode");
CREATE UNIQUE INDEX "ProductionMaterialReturn_kitId_revision_key" ON "ProductionMaterialReturn"("kitId","revision");
CREATE INDEX "ProductionMaterialReturn_status_requestedAt_idx" ON "ProductionMaterialReturn"("status","requestedAt");
CREATE INDEX "ProductionMaterialReturn_destinationLocationId_status_idx" ON "ProductionMaterialReturn"("destinationLocationId","status");
-- A REJECTED request stays in history, but one active or received return per kit.
CREATE UNIQUE INDEX "ProductionMaterialReturn_active_kit_key" ON "ProductionMaterialReturn"("kitId") WHERE "status" IN ('REQUESTED','RECEIVED');
CREATE TABLE "ProductionMaterialReturnLine" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "returnId" TEXT NOT NULL,
  "kitLineId" TEXT NOT NULL,
  "sourceBatchId" TEXT NOT NULL,
  "receivedBatchId" TEXT,
  "quantity" DECIMAL(18,4) NOT NULL,
  CONSTRAINT "ProductionMaterialReturnLine_quantity_check" CHECK ("quantity" >= 0),
  CONSTRAINT "ProductionMaterialReturnLine_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "ProductionMaterialReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturnLine_kitLineId_fkey" FOREIGN KEY ("kitLineId") REFERENCES "MaterialIssueKitLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturnLine_sourceBatchId_fkey" FOREIGN KEY ("sourceBatchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReturnLine_receivedBatchId_fkey" FOREIGN KEY ("receivedBatchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionMaterialReturnLine_returnId_kitLineId_key" ON "ProductionMaterialReturnLine"("returnId","kitLineId");
CREATE UNIQUE INDEX "ProductionMaterialReturnLine_receivedBatchId_key" ON "ProductionMaterialReturnLine"("receivedBatchId");
CREATE INDEX "ProductionMaterialReturnLine_kitLineId_idx" ON "ProductionMaterialReturnLine"("kitLineId");
