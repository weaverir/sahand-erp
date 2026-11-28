-- New kit ledger; no existing warehouse rows or quantities are rewritten.
CREATE TYPE "MaterialKitStatus" AS ENUM ('PREPARED', 'ISSUED', 'ACCEPTED', 'CANCELLED');

CREATE TABLE "MaterialIssueKit" (
  "id" TEXT NOT NULL,
  "qrCode" TEXT NOT NULL,
  "workOrderId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "targetFinishedPieces" INTEGER NOT NULL,
  "sourceLocationId" TEXT NOT NULL,
  "receiverUserId" TEXT NOT NULL,
  "preparedByUserId" TEXT NOT NULL,
  "issuedByUserId" TEXT,
  "status" "MaterialKitStatus" NOT NULL DEFAULT 'PREPARED',
  "issuedAt" TIMESTAMP(3),
  "acceptedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MaterialIssueKit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MaterialIssueKit_targetFinishedPieces_check" CHECK ("targetFinishedPieces" BETWEEN 1 AND 100),
  CONSTRAINT "MaterialIssueKit_sequence_check" CHECK ("sequence" > 0)
);
CREATE UNIQUE INDEX "MaterialIssueKit_qrCode_key" ON "MaterialIssueKit"("qrCode");
CREATE INDEX "MaterialIssueKit_workOrderId_sequence_idx" ON "MaterialIssueKit"("workOrderId", "sequence");
-- Additional safety invariant not representable by Prisma v6 schema: cancelled kits may be re-prepared.
CREATE UNIQUE INDEX "MaterialIssueKit_active_sequence_key" ON "MaterialIssueKit"("workOrderId", "sequence") WHERE "status" <> 'CANCELLED';
CREATE INDEX "MaterialIssueKit_receiverUserId_status_idx" ON "MaterialIssueKit"("receiverUserId", "status");
CREATE INDEX "MaterialIssueKit_status_createdAt_idx" ON "MaterialIssueKit"("status", "createdAt");

CREATE TABLE "MaterialIssueKitLine" (
  "id" TEXT NOT NULL,
  "kitId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "reservationId" TEXT NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "lineNumber" INTEGER NOT NULL,
  CONSTRAINT "MaterialIssueKitLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MaterialIssueKitLine_positive_check" CHECK ("quantity" > 0),
  CONSTRAINT "MaterialIssueKitLine_lineNumber_check" CHECK ("lineNumber" > 0)
);
CREATE UNIQUE INDEX "MaterialIssueKitLine_reservationId_key" ON "MaterialIssueKitLine"("reservationId");
CREATE UNIQUE INDEX "MaterialIssueKitLine_kitId_lineNumber_key" ON "MaterialIssueKitLine"("kitId", "lineNumber");
CREATE INDEX "MaterialIssueKitLine_itemId_batchId_idx" ON "MaterialIssueKitLine"("itemId", "batchId");

ALTER TABLE "MaterialIssueKit" ADD CONSTRAINT "MaterialIssueKit_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKit" ADD CONSTRAINT "MaterialIssueKit_sourceLocationId_fkey" FOREIGN KEY ("sourceLocationId") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKit" ADD CONSTRAINT "MaterialIssueKit_receiverUserId_fkey" FOREIGN KEY ("receiverUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKit" ADD CONSTRAINT "MaterialIssueKit_preparedByUserId_fkey" FOREIGN KEY ("preparedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKit" ADD CONSTRAINT "MaterialIssueKit_issuedByUserId_fkey" FOREIGN KEY ("issuedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKitLine" ADD CONSTRAINT "MaterialIssueKitLine_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "MaterialIssueKit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKitLine" ADD CONSTRAINT "MaterialIssueKitLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKitLine" ADD CONSTRAINT "MaterialIssueKitLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MaterialIssueKitLine" ADD CONSTRAINT "MaterialIssueKitLine_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "StockReservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
