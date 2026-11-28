BEGIN;
CREATE TABLE "ProductionSupplyRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "salesOrderId" TEXT NOT NULL REFERENCES "SalesProductionRelease"("salesOrderId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "itemId" TEXT NOT NULL REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "locationId" TEXT NOT NULL REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "itemSku" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "unit" "UnitOfMeasure" NOT NULL,
  "requiredQuantity" DECIMAL(18,4) NOT NULL,
  "coveredQuantity" DECIMAL(18,4) NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "requiredBy" DATE NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionSupplyRequest_quantity_check" CHECK (
    "quantity" > 0 AND "coveredQuantity" >= 0 AND "requiredQuantity" = "coveredQuantity" + "quantity"
    AND ("unit" NOT IN ('PIECE','BOX','ROLL','SET') OR (trunc("requiredQuantity") = "requiredQuantity" AND trunc("coveredQuantity") = "coveredQuantity" AND trunc("quantity") = "quantity"))
  )
);
CREATE UNIQUE INDEX "ProductionSupplyRequest_salesOrderId_itemId_key" ON "ProductionSupplyRequest"("salesOrderId", "itemId");
CREATE INDEX "ProductionSupplyRequest_requiredBy_createdAt_idx" ON "ProductionSupplyRequest"("requiredBy", "createdAt");
CREATE INDEX "ProductionSupplyRequest_itemId_idx" ON "ProductionSupplyRequest"("itemId");
CREATE INDEX "ProductionSupplyRequest_locationId_idx" ON "ProductionSupplyRequest"("locationId");
COMMIT;
