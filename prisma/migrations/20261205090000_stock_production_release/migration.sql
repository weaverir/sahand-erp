-- Independent make-to-stock provenance. Historical orders remain unchanged.
ALTER TABLE "WorkOrder" ADD COLUMN "stockProductionRequestId" TEXT;
CREATE UNIQUE INDEX "WorkOrder_stockProductionRequestId_key" ON "WorkOrder"("stockProductionRequestId");
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_stockProductionRequestId_fkey" FOREIGN KEY ("stockProductionRequestId") REFERENCES "StockProductionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WorkOrder" ADD CONSTRAINT "WorkOrder_stock_origin_check" CHECK ("stockProductionRequestId" IS NULL OR "salesOrderLineId" IS NULL);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'stock_prod_req_approve_20261205', 'production.stock_production_request.approve', 'آزادسازی دستور ساخت تولید مازاد', "id", 'stock_production_request', 'approve', CURRENT_TIMESTAMP FROM "Module" WHERE "key" = 'production' ON CONFLICT DO NOTHING;
