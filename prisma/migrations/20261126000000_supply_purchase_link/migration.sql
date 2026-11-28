BEGIN;
ALTER TABLE "WarehousePurchaseRequest" ADD COLUMN "productionSupplyRequestId" TEXT, ADD COLUMN "productionSupplyEvidence" JSONB;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "WarehousePurchaseRequest_productionSupplyRequestId_fkey" FOREIGN KEY ("productionSupplyRequestId") REFERENCES "ProductionSupplyRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "purchase_supply_provenance" CHECK (("productionSupplyRequestId" IS NULL AND "productionSupplyEvidence" IS NULL) OR ("productionSupplyRequestId" IS NOT NULL AND "productionSupplyEvidence" IS NOT NULL AND jsonb_typeof("productionSupplyEvidence") = 'object' AND "workOrderId" IS NULL AND "mrpBomVersionId" IS NULL AND "mrpEvidence" IS NULL));
CREATE INDEX "WarehousePurchaseRequest_productionSupplyRequestId_idx" ON "WarehousePurchaseRequest"("productionSupplyRequestId");
CREATE UNIQUE INDEX "purchase_supply_active_unique" ON "WarehousePurchaseRequest"("productionSupplyRequestId") WHERE "productionSupplyRequestId" IS NOT NULL AND "status" IN ('PENDING','APPROVED');
COMMIT;
