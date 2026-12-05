-- Preserve existing sales supply requests; each new request has exactly one genuine origin.
ALTER TABLE "ProductionSupplyRequest" ALTER COLUMN "salesOrderId" DROP NOT NULL;
ALTER TABLE "ProductionSupplyRequest" ADD COLUMN "stockWorkOrderId" TEXT;
ALTER TABLE "ProductionSupplyRequest" ADD CONSTRAINT "ProductionSupplyRequest_stockWorkOrderId_fkey" FOREIGN KEY ("stockWorkOrderId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ProductionSupplyRequest_stockWorkOrderId_itemId_key" ON "ProductionSupplyRequest"("stockWorkOrderId", "itemId");
ALTER TABLE "ProductionSupplyRequest" ADD CONSTRAINT "ProductionSupplyRequest_single_origin_check" CHECK (("salesOrderId" IS NOT NULL AND "stockWorkOrderId" IS NULL) OR ("salesOrderId" IS NULL AND "stockWorkOrderId" IS NOT NULL));
