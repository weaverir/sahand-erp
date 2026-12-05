BEGIN;
CREATE TABLE "WarehouseIssueSlip" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "recipient" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "commandJson" TEXT NOT NULL,
  "snapshotJson" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "decidedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WarehouseIssueSlip_state_check" CHECK (
    ("status" = 'DRAFT' AND "revision" = 1 AND "decidedAt" IS NULL AND "decidedByUserId" IS NULL AND "decisionNote" IS NULL)
    OR ("status" IN ('POSTED','CANCELLED') AND "revision" = 2 AND "decidedAt" IS NOT NULL AND "decidedByUserId" IS NOT NULL AND "decisionNote" IS NOT NULL AND "decidedAt" >= "createdAt" AND ("status" <> 'POSTED' OR "createdByUserId" <> "decidedByUserId"))
  )
);
CREATE INDEX "WarehouseIssueSlip_createdAt_idx" ON "WarehouseIssueSlip"("createdAt");
CREATE INDEX "WarehouseIssueSlip_status_createdAt_idx" ON "WarehouseIssueSlip"("status","createdAt");
COMMIT;
