BEGIN;
ALTER TABLE "WarehousePurchaseRequest" ADD COLUMN "supplyCycleClosedAt" TIMESTAMP(3), ADD COLUMN "supplyCycleClosedByUserId" TEXT, ADD COLUMN "supplyCycleCloseNote" TEXT;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "WarehousePurchaseRequest_supplyCycleClosedByUserId_fkey" FOREIGN KEY ("supplyCycleClosedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "supply_purchase_cycle_close_evidence" CHECK (("supplyCycleClosedAt" IS NULL AND "supplyCycleClosedByUserId" IS NULL AND "supplyCycleCloseNote" IS NULL) OR ("productionSupplyRequestId" IS NOT NULL AND "status" = 'APPROVED' AND "supplyCycleClosedAt" IS NOT NULL AND "supplyCycleClosedByUserId" IS NOT NULL AND "supplyCycleClosedByUserId" <> "requestedByUserId" AND "decidedAt" IS NOT NULL AND "supplyCycleClosedAt" >= "decidedAt" AND "supplyCycleCloseNote" IS NOT NULL AND char_length(btrim("supplyCycleCloseNote")) BETWEEN 3 AND 1000));
DROP INDEX "purchase_supply_active_unique";
CREATE UNIQUE INDEX "purchase_supply_active_unique" ON "WarehousePurchaseRequest"("productionSupplyRequestId") WHERE "productionSupplyRequestId" IS NOT NULL AND "status" IN ('PENDING','APPROVED') AND "supplyCycleClosedAt" IS NULL;
COMMIT;
