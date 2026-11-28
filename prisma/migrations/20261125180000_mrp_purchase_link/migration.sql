-- Existing manual purchase requests remain unlinked.
ALTER TABLE "WarehousePurchaseRequest" ADD COLUMN "workOrderId" TEXT,
  ADD COLUMN "mrpBomVersionId" TEXT,
  ADD COLUMN "mrpEvidence" JSONB;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "WarehousePurchaseRequest_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "WarehousePurchaseRequest_mrpBomVersionId_fkey" FOREIGN KEY ("mrpBomVersionId") REFERENCES "BomVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WarehousePurchaseRequest" ADD CONSTRAINT "purchase_request_mrp_provenance" CHECK (("workOrderId" IS NULL AND "mrpBomVersionId" IS NULL AND "mrpEvidence" IS NULL) OR ("workOrderId" IS NOT NULL AND "mrpBomVersionId" IS NOT NULL AND "mrpEvidence" IS NOT NULL AND jsonb_typeof("mrpEvidence") = 'object'));
-- A rejected/cancelled request can be retried. Approved requests remain linked permanently.
CREATE UNIQUE INDEX "purchase_request_active_mrp_need" ON "WarehousePurchaseRequest"("workOrderId", "itemId") WHERE "workOrderId" IS NOT NULL AND "status" IN ('PENDING','APPROVED');
CREATE INDEX "WarehousePurchaseRequest_workOrderId_idx" ON "WarehousePurchaseRequest"("workOrderId");
CREATE INDEX "WarehousePurchaseRequest_mrpBomVersionId_idx" ON "WarehousePurchaseRequest"("mrpBomVersionId");
