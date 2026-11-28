-- New tables only: no changes to inventory, BOM, prior production records, or accounting.
CREATE TYPE "ProductionMachineStatus" AS ENUM ('ACTIVE','MAINTENANCE','INACTIVE');
CREATE TYPE "ProductionDowntimeReason" AS ENUM ('MACHINE_FAILURE','POWER_OUTAGE','PLANNED_MAINTENANCE','MATERIAL_SHORTAGE','OPERATOR_RELATED','OTHER');
CREATE TYPE "ProductionDowntimeStatus" AS ENUM ('REPORTED','CONFIRMED','REJECTED');
CREATE TYPE "ProductionHandoffStatus" AS ENUM ('OFFERED','ACCEPTED','SUBMITTED','VERIFIED');

CREATE TABLE "ProductionMachine" (
 "id" TEXT PRIMARY KEY, "code" TEXT NOT NULL, "name" TEXT NOT NULL,
 "workCenterCode" TEXT NOT NULL, "status" "ProductionMachineStatus" NOT NULL DEFAULT 'ACTIVE',
 "description" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "ProductionMachine_code_key" ON "ProductionMachine"("code");
CREATE INDEX "ProductionMachine_workCenterCode_status_idx" ON "ProductionMachine"("workCenterCode","status");

CREATE TABLE "ProductionShiftSession" (
 "id" TEXT PRIMARY KEY, "workOrderId" TEXT NOT NULL, "workShiftId" TEXT NOT NULL,
 "workDate" DATE NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL,"endsAt" TIMESTAMP(3) NOT NULL,
 "supervisorUserId" TEXT NOT NULL,"createdByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionShiftSession_dates_check" CHECK ("endsAt">"startsAt" AND "endsAt"<="startsAt"+INTERVAL '16 hours'),
 CONSTRAINT "ProductionShiftSession_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionShiftSession_workShiftId_fkey" FOREIGN KEY ("workShiftId") REFERENCES "WorkShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionShiftSession_supervisorUserId_fkey" FOREIGN KEY ("supervisorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionShiftSession_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionShiftSession_workOrderId_workShiftId_workDate_key" ON "ProductionShiftSession"("workOrderId","workShiftId","workDate");
CREATE INDEX "ProductionShiftSession_workShiftId_workDate_idx" ON "ProductionShiftSession"("workShiftId","workDate");
CREATE INDEX "ProductionShiftSession_supervisorUserId_workDate_idx" ON "ProductionShiftSession"("supervisorUserId","workDate");

CREATE TABLE "ProductionMachineAssignment" (
 "id" TEXT PRIMARY KEY, "sessionId" TEXT NOT NULL,"machineId" TEXT NOT NULL,
 "operatorUserId" TEXT NOT NULL,"assignedByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionMachineAssignment_sessionId_fkey" FOREIGN KEY("sessionId") REFERENCES "ProductionShiftSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionMachineAssignment_machineId_fkey" FOREIGN KEY("machineId") REFERENCES "ProductionMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionMachineAssignment_operatorUserId_fkey" FOREIGN KEY("operatorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionMachineAssignment_assignedByUserId_fkey" FOREIGN KEY("assignedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionMachineAssignment_sessionId_machineId_key" ON "ProductionMachineAssignment"("sessionId","machineId");
CREATE UNIQUE INDEX "ProductionMachineAssignment_sessionId_operatorUserId_key" ON "ProductionMachineAssignment"("sessionId","operatorUserId");
CREATE INDEX "ProductionMachineAssignment_operatorUserId_createdAt_idx" ON "ProductionMachineAssignment"("operatorUserId","createdAt");

CREATE TABLE "ProductionMachineDowntime" (
 "id" TEXT PRIMARY KEY,"assignmentId" TEXT NOT NULL,
 "reason" "ProductionDowntimeReason" NOT NULL,"status" "ProductionDowntimeStatus" NOT NULL DEFAULT 'REPORTED',
 "startsAt" TIMESTAMP(3) NOT NULL,"endsAt" TIMESTAMP(3) NOT NULL,"notes" TEXT NOT NULL,
 "reportedByUserId" TEXT NOT NULL,"decidedByUserId" TEXT,"decidedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionMachineDowntime_positive_check" CHECK ("endsAt">"startsAt"),
 CONSTRAINT "ProductionMachineDowntime_assignmentId_fkey" FOREIGN KEY("assignmentId") REFERENCES "ProductionMachineAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionMachineDowntime_reportedByUserId_fkey" FOREIGN KEY("reportedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionMachineDowntime_decidedByUserId_fkey" FOREIGN KEY("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "ProductionMachineDowntime_assignmentId_status_startsAt_idx" ON "ProductionMachineDowntime"("assignmentId","status","startsAt");

CREATE TABLE "ProductionStationHandoff" (
 "id" TEXT PRIMARY KEY,"qrCode" TEXT NOT NULL,"kitId" TEXT NOT NULL,"routingStepId" TEXT NOT NULL,
 "assignmentId" TEXT NOT NULL,"sequence" INTEGER NOT NULL,
 "status" "ProductionHandoffStatus" NOT NULL DEFAULT 'OFFERED',
 "inputUnit" "UnitOfMeasure" NOT NULL,"inputQuantity" DECIMAL(18,4) NOT NULL,
 "outputUnit" "UnitOfMeasure" NOT NULL,"goodQuantity" DECIMAL(18,4),"rejectedQuantity" DECIMAL(18,4),
 "notes" TEXT,"offeredByUserId" TEXT NOT NULL,"acceptedByUserId" TEXT,
 "submittedByUserId" TEXT,"verifiedByUserId" TEXT,
 "acceptedAt" TIMESTAMP(3),"submittedAt" TIMESTAMP(3),"verifiedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionStationHandoff_quantities_check" CHECK ("inputQuantity">0 AND ("goodQuantity" IS NULL OR "goodQuantity">=0) AND ("rejectedQuantity" IS NULL OR "rejectedQuantity">=0)),
 CONSTRAINT "ProductionStationHandoff_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "MaterialIssueKit"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_routingStepId_fkey" FOREIGN KEY ("routingStepId") REFERENCES "RoutingStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "ProductionMachineAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_offeredByUserId_fkey" FOREIGN KEY ("offeredByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionStationHandoff_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionStationHandoff_qrCode_key" ON "ProductionStationHandoff"("qrCode");
CREATE UNIQUE INDEX "ProductionStationHandoff_kitId_sequence_key" ON "ProductionStationHandoff"("kitId","sequence");
CREATE INDEX "ProductionStationHandoff_assignmentId_status_idx" ON "ProductionStationHandoff"("assignmentId","status");
CREATE INDEX "ProductionStationHandoff_kitId_status_idx" ON "ProductionStationHandoff"("kitId","status");
