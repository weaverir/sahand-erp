-- Phase 20: additive, versioned machine + routing step standards. No payroll or stock mutation.
CREATE TYPE "ProductionStandardStatus" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');
CREATE TABLE "ProductionOperationStandard" (
  "id" TEXT NOT NULL,
  "machineId" TEXT NOT NULL,
  "routingStepId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "ProductionStandardStatus" NOT NULL DEFAULT 'DRAFT',
  "outputUnit" "UnitOfMeasure" NOT NULL,
  "goodPerHour" DECIMAL(18,4) NOT NULL,
  "notes" TEXT,
  "createdByUserId" TEXT NOT NULL,
  "approvedByUserId" TEXT,
  "activatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionOperationStandard_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ProductionOperationStandard_positive_rate" CHECK ("goodPerHour" > 0),
  CONSTRAINT "ProductionOperationStandard_activation_integrity" CHECK (
    ("status" = 'DRAFT' AND "activatedAt" IS NULL AND "approvedByUserId" IS NULL)
    OR ("status" IN ('ACTIVE', 'RETIRED') AND "activatedAt" IS NOT NULL AND "approvedByUserId" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "ProductionOperationStandard_machineId_routingStepId_version_key" ON "ProductionOperationStandard" ("machineId", "routingStepId", "version");
CREATE INDEX "ProductionOperationStandard_machineId_routingStepId_status_idx" ON "ProductionOperationStandard" ("machineId", "routingStepId", "status");
CREATE INDEX "ProductionOperationStandard_routingStepId_activatedAt_idx" ON "ProductionOperationStandard" ("routingStepId", "activatedAt");
-- One active rate per machine/operation; other versions stay immutable.
CREATE UNIQUE INDEX "ProductionOperationStandard_one_active_pair" ON "ProductionOperationStandard" ("machineId", "routingStepId") WHERE "status" = 'ACTIVE';
ALTER TABLE "ProductionOperationStandard" ADD CONSTRAINT "ProductionOperationStandard_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "ProductionMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionOperationStandard" ADD CONSTRAINT "ProductionOperationStandard_routingStepId_fkey" FOREIGN KEY ("routingStepId") REFERENCES "RoutingStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
