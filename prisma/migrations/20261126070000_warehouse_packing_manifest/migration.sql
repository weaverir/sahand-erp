BEGIN;
CREATE TABLE "WarehousePackingManifest" (
 "id" TEXT PRIMARY KEY, "salesOrderId" TEXT NOT NULL REFERENCES "SalesOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "status" TEXT NOT NULL DEFAULT 'DRAFT', "createdByUserId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "note" TEXT NOT NULL,
 "cancelledByUserId" TEXT, "cancelledAt" TIMESTAMP(3), "cancelNote" TEXT,
 CHECK (("status"='DRAFT' AND "cancelledAt" IS NULL AND "cancelledByUserId" IS NULL AND "cancelNote" IS NULL) OR ("status"='CANCELLED' AND "cancelledAt">="createdAt" AND "cancelledByUserId" IS NOT NULL AND "cancelNote" IS NOT NULL AND "cancelledAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "WarehousePackingManifest_one_active" ON "WarehousePackingManifest"("salesOrderId") WHERE "status"='DRAFT';
CREATE INDEX "WarehousePackingManifest_salesOrderId_status_idx" ON "WarehousePackingManifest"("salesOrderId","status");
CREATE TABLE "WarehousePackingPackage" (
 "id" TEXT PRIMARY KEY, "manifestId" TEXT NOT NULL REFERENCES "WarehousePackingManifest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "sequence" INTEGER NOT NULL CHECK ("sequence" BETWEEN 1 AND 40), "salesOrderLineId" TEXT NOT NULL REFERENCES "SalesOrderLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "itemId" TEXT NOT NULL REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE, "batchId" TEXT NOT NULL REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE, "locationId" TEXT NOT NULL REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "quantity" DECIMAL(18,4) NOT NULL CHECK ("quantity">0 AND trunc("quantity")="quantity"),
 "initialQuantity" DECIMAL(18,4) NOT NULL CHECK ("initialQuantity">=0 AND trunc("initialQuantity")="initialQuantity"),
 "producedQuantity" DECIMAL(18,4) NOT NULL CHECK ("producedQuantity">=0 AND trunc("producedQuantity")="producedQuantity"),
 "producedReservationId" TEXT REFERENCES "StockReservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CHECK ("quantity"="initialQuantity"+"producedQuantity"),
 CHECK (("producedQuantity"=0 AND "producedReservationId" IS NULL) OR ("producedQuantity">0 AND "producedReservationId" IS NOT NULL))
);
CREATE UNIQUE INDEX "WarehousePackingPackage_manifestId_sequence_key" ON "WarehousePackingPackage"("manifestId","sequence");
CREATE UNIQUE INDEX "WarehousePackingPackage_producedReservationId_key" ON "WarehousePackingPackage"("producedReservationId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT x.id,x.key,x.name,p."moduleId",'packing',x.action FROM "Permission" p CROSS JOIN (VALUES
 ('warehouse-packing-view-33g2a','warehouse.packing.view','مشاهده بسته‌بندی سفارش','view'),
 ('warehouse-packing-manage-33g2a','warehouse.packing.manage','ثبت پیش‌نویس بسته‌بندی سفارش','manage')
) AS x(id,key,name,action) WHERE p."key"='warehouse.stock.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.stock.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='packing' AND ((p."key"='warehouse.packing.view' AND p."action"='view') OR (p."key"='warehouse.packing.manage' AND p."action"='manage'))) <> 2 THEN RAISE EXCEPTION 'Packing permissions missing or inconsistent'; END IF;
END $$;
COMMIT;
