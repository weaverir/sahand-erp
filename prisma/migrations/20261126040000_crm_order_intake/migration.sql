BEGIN;
CREATE TABLE "CrmOrderIntake" (
  "externalReference" TEXT NOT NULL CHECK ("externalReference" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$'),
  "salesOrderId" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL CHECK ("payloadHash" ~ '^[a-f0-9]{64}$'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CrmOrderIntake_pkey" PRIMARY KEY ("externalReference"),
  CONSTRAINT "CrmOrderIntake_salesOrderId_fkey" FOREIGN KEY ("salesOrderId") REFERENCES "SalesProductionReview"("salesOrderId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CrmOrderIntake_salesOrderId_key" ON "CrmOrderIntake"("salesOrderId");
COMMIT;
