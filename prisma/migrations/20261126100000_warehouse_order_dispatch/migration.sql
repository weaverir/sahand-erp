BEGIN;
ALTER TYPE "SalesOrderStatus" ADD VALUE 'DISPATCHED';
-- Replace only the existing lifecycle check; preserve the DRAFT and CANCELLED invariants.
ALTER TABLE "WarehousePackingManifest" DROP CONSTRAINT "WarehousePackingManifest_check";
ALTER TABLE "WarehousePackingManifest" ADD CONSTRAINT "WarehousePackingManifest_lifecycle_check" CHECK (
 ("status" IN ('DRAFT','DISPATCHED') AND "cancelledAt" IS NULL AND "cancelledByUserId" IS NULL AND "cancelNote" IS NULL)
 OR ("status"='CANCELLED' AND "cancelledAt">="createdAt" AND "cancelledByUserId" IS NOT NULL AND "cancelNote" IS NOT NULL AND "cancelledAt" IS NOT NULL)
);
CREATE TABLE "WarehouseOrderDispatch" (
 "id" TEXT PRIMARY KEY,
 "salesOrderId" TEXT NOT NULL REFERENCES "SalesOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "manifestId" TEXT NOT NULL REFERENCES "WarehousePackingManifest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "deliveryId" TEXT NOT NULL REFERENCES "Delivery"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "postedByUserId" TEXT NOT NULL,
 "postedAt" TIMESTAMP(3) NOT NULL,
 "note" TEXT NOT NULL CHECK (length(trim("note")) BETWEEN 3 AND 500),
 "evidence" JSONB NOT NULL
);
CREATE UNIQUE INDEX "WarehouseOrderDispatch_salesOrderId_key" ON "WarehouseOrderDispatch"("salesOrderId");
CREATE UNIQUE INDEX "WarehouseOrderDispatch_manifestId_key" ON "WarehouseOrderDispatch"("manifestId");
CREATE UNIQUE INDEX "WarehouseOrderDispatch_deliveryId_key" ON "WarehouseOrderDispatch"("deliveryId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'warehouse-packing-dispatch-33g3b','warehouse.packing.dispatch','صدور قطعی حواله خروج سفارش',p."moduleId",'packing','dispatch' FROM "Permission" p WHERE p."key"='warehouse.packing.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.packing.view' AND v."moduleId"=p."moduleId" WHERE p."key"='warehouse.packing.dispatch' AND p."resource"='packing' AND p."action"='dispatch') THEN RAISE EXCEPTION 'Dispatch permission missing or inconsistent'; END IF;
END $$;
COMMIT;
