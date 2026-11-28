BEGIN;
CREATE TYPE "ProductionAllocationMode" AS ENUM ('LEGACY','MANUAL','SUGGESTED','AUTO');
ALTER TABLE "ProductionMachine" ADD COLUMN "managedAssignments" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProductionMachineAssignment" ADD COLUMN "routingStepId" TEXT,
 ADD COLUMN "allocationMode" "ProductionAllocationMode" NOT NULL DEFAULT 'LEGACY';
ALTER TABLE "ProductionMachineAssignment" ADD CONSTRAINT "ProductionMachineAssignment_routingStepId_fkey" FOREIGN KEY ("routingStepId") REFERENCES "RoutingStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionMachineAssignment" ADD CONSTRAINT "ProductionMachineAssignment_mode_check" CHECK (("routingStepId" IS NULL) = ("allocationMode" = 'LEGACY'));
-- A machine still has exactly one assignment per session. Operator concurrency is
-- checked in serializable transactions; legacy sessions retain the old limit.
DROP INDEX "ProductionMachineAssignment_sessionId_operatorUserId_key";
CREATE INDEX "ProductionMachineAssignment_sessionId_operatorUserId_idx" ON "ProductionMachineAssignment"("sessionId","operatorUserId");
CREATE INDEX "ProductionMachineAssignment_routingStepId_idx" ON "ProductionMachineAssignment"("routingStepId");
CREATE TABLE "ProductionOperatorCapacity" (
 "operatorUserId" TEXT PRIMARY KEY, "maxMachines" INTEGER NOT NULL DEFAULT 1, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ProductionOperatorCapacity_range_check" CHECK ("maxMachines" BETWEEN 1 AND 8),
 CONSTRAINT "ProductionOperatorCapacity_operatorUserId_fkey" FOREIGN KEY ("operatorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "ProductionOperatorQualification" (
 "id" TEXT PRIMARY KEY, "machineId" TEXT NOT NULL, "operatorUserId" TEXT NOT NULL, "routingStepId" TEXT NOT NULL,
 "enabled" BOOLEAN NOT NULL DEFAULT true, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "ProductionOperatorQualification_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "ProductionMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionOperatorQualification_operatorUserId_fkey" FOREIGN KEY ("operatorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionOperatorQualification_routingStepId_fkey" FOREIGN KEY ("routingStepId") REFERENCES "RoutingStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProdOperatorQualification_machine_operator_step_key" ON "ProductionOperatorQualification"("machineId","operatorUserId","routingStepId");
CREATE INDEX "ProdOperatorQualification_machine_step_enabled_idx" ON "ProductionOperatorQualification"("machineId","routingStepId","enabled");
CREATE INDEX "ProductionOperatorQualification_operatorUserId_idx" ON "ProductionOperatorQualification"("operatorUserId");
COMMIT;
