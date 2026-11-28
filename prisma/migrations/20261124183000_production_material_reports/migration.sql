-- Additive production material reports. Does not post, release, or edit inventory.
CREATE TYPE "ProductionMaterialReportStatus" AS ENUM ('SUBMITTED','VERIFIED','REJECTED');
CREATE TABLE "ProductionMaterialReport" (
  "id" TEXT PRIMARY KEY,
  "handoffId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "status" "ProductionMaterialReportStatus" NOT NULL DEFAULT 'SUBMITTED',
  "notes" TEXT NOT NULL,
  "reviewNotes" TEXT,
  "reportedByUserId" TEXT NOT NULL,
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionMaterialReport_revision_check" CHECK ("revision" >= 1),
  CONSTRAINT "ProductionMaterialReport_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "ProductionStationHandoff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReport_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReport_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionMaterialReport_handoffId_revision_key" ON "ProductionMaterialReport"("handoffId","revision");
CREATE INDEX "ProductionMaterialReport_status_createdAt_idx" ON "ProductionMaterialReport"("status","createdAt");
-- Only one open/approved report per station handoff; rejected revisions remain immutable in history.
CREATE UNIQUE INDEX "ProductionMaterialReport_active_handoff_key" ON "ProductionMaterialReport"("handoffId") WHERE "status" IN ('SUBMITTED','VERIFIED');
CREATE TABLE "ProductionMaterialReportLine" (
  "id" TEXT PRIMARY KEY,
  "reportId" TEXT NOT NULL,
  "kitLineId" TEXT NOT NULL,
  "consumedQuantity" DECIMAL(18,4) NOT NULL,
  "scrapQuantity" DECIMAL(18,4) NOT NULL,
  "observedRemaining" DECIMAL(18,4) NOT NULL,
  CONSTRAINT "ProductionMaterialReportLine_quantities_check" CHECK ("consumedQuantity" >= 0 AND "scrapQuantity" >= 0 AND "observedRemaining" >= 0),
  CONSTRAINT "ProductionMaterialReportLine_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ProductionMaterialReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProductionMaterialReportLine_kitLineId_fkey" FOREIGN KEY ("kitLineId") REFERENCES "MaterialIssueKitLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionMaterialReportLine_reportId_kitLineId_key" ON "ProductionMaterialReportLine"("reportId","kitLineId");
CREATE INDEX "ProductionMaterialReportLine_kitLineId_idx" ON "ProductionMaterialReportLine"("kitLineId");
