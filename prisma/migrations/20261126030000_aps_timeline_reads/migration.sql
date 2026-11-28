BEGIN;
CREATE TABLE "ApsTimelineRead" (
  "userId" TEXT NOT NULL,
  "baselineId" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('APPROVED', 'REVOKED')),
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApsTimelineRead_pkey" PRIMARY KEY ("userId", "baselineId", "kind"),
  CONSTRAINT "ApsTimelineRead_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ApsTimelineRead_baselineId_fkey" FOREIGN KEY ("baselineId") REFERENCES "ProductionApsBaseline"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ApsTimelineRead_baselineId_idx" ON "ApsTimelineRead"("baselineId");
COMMIT;
