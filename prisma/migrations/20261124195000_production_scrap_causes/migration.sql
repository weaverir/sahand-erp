-- Additive, evidence-linked root cause tracking: does not mutate stock, wages or production history.
CREATE TYPE "ProductionScrapSourceType" AS ENUM ('OUTPUT', 'MATERIAL');
CREATE TYPE "ProductionScrapCause" AS ENUM ('MACHINE_FAILURE', 'RAW_MATERIAL_DEFECT', 'PROCESS_ERROR', 'SETUP_LOSS', 'POWER_OUTAGE', 'OPERATOR_ERROR', 'UNDETERMINED');
CREATE TYPE "ProductionScrapCaseStatus" AS ENUM ('REPORTED', 'CONFIRMED', 'REJECTED');
CREATE TABLE "ProductionScrapCase" (
    "id" TEXT NOT NULL,
    "handoffId" TEXT NOT NULL,
    "sourceType" "ProductionScrapSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit" "UnitOfMeasure" NOT NULL,
    "cause" "ProductionScrapCause" NOT NULL,
    "status" "ProductionScrapCaseStatus" NOT NULL DEFAULT 'REPORTED',
    "note" TEXT NOT NULL,
    "reviewNote" TEXT,
    "reportedByUserId" TEXT NOT NULL,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductionScrapCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductionScrapCase_sourceType_sourceId_revision_key" ON "ProductionScrapCase"("sourceType", "sourceId", "revision");
CREATE INDEX "ProductionScrapCase_handoffId_createdAt_idx" ON "ProductionScrapCase"("handoffId", "createdAt");
CREATE INDEX "ProductionScrapCase_status_createdAt_idx" ON "ProductionScrapCase"("status", "createdAt");
ALTER TABLE "ProductionScrapCase" ADD CONSTRAINT "ProductionScrapCase_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "ProductionStationHandoff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
