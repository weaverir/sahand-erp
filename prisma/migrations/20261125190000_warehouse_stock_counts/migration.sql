BEGIN;
CREATE TYPE "WarehouseStockCountStatus" AS ENUM ('OPEN','SUBMITTED','APPROVED','REJECTED','CANCELLED');
CREATE TABLE "WarehouseStockCount" (
  "id" TEXT PRIMARY KEY,
  "itemId" TEXT NOT NULL, "batchId" TEXT NOT NULL, "locationId" TEXT NOT NULL,
  "sku" TEXT NOT NULL, "itemName" TEXT NOT NULL, "batchNumber" TEXT NOT NULL, "locationName" TEXT NOT NULL,
  "unit" "UnitOfMeasure" NOT NULL,
  "bookQuantity" DECIMAL(18,4) NOT NULL, "countedQuantity" DECIMAL(18,4),
  "fingerprint" TEXT NOT NULL,
  "status" "WarehouseStockCountStatus" NOT NULL DEFAULT 'OPEN', "revision" INTEGER NOT NULL DEFAULT 1,
  "startNote" TEXT NOT NULL, "countNote" TEXT, "decisionNote" TEXT,
  "createdByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "decidedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "submittedAt" TIMESTAMP(3), "decidedAt" TIMESTAMP(3),
  CONSTRAINT "stock_count_quantity" CHECK ("bookQuantity">=0 AND ("countedQuantity" IS NULL OR "countedQuantity">=0) AND ("unit" NOT IN ('PIECE','BOX','ROLL','SET') OR ("bookQuantity"=trunc("bookQuantity") AND ("countedQuantity" IS NULL OR "countedQuantity"=trunc("countedQuantity"))))) ,
  CONSTRAINT "stock_count_notes" CHECK (char_length(btrim("startNote")) BETWEEN 3 AND 1000 AND ("countNote" IS NULL OR char_length(btrim("countNote")) BETWEEN 3 AND 1000) AND ("decisionNote" IS NULL OR char_length(btrim("decisionNote")) BETWEEN 3 AND 1000)),
  CONSTRAINT "stock_count_submission" CHECK (("countedQuantity" IS NULL AND "countNote" IS NULL AND "submittedAt" IS NULL) OR ("countedQuantity" IS NOT NULL AND "countNote" IS NOT NULL AND "submittedAt" IS NOT NULL AND "submittedAt">="createdAt")),
  CONSTRAINT "stock_count_state" CHECK (
    ("status"='OPEN' AND "revision"=1 AND "submittedAt" IS NULL AND "decidedByUserId" IS NULL AND "decidedAt" IS NULL AND "decisionNote" IS NULL) OR
    ("status"='SUBMITTED' AND "revision"=2 AND "submittedAt" IS NOT NULL AND "decidedByUserId" IS NULL AND "decidedAt" IS NULL AND "decisionNote" IS NULL) OR
    ("status" IN ('APPROVED','REJECTED') AND "revision"=3 AND "submittedAt" IS NOT NULL AND "decidedByUserId" IS NOT NULL AND "decidedByUserId"<>"createdByUserId" AND "decidedAt" IS NOT NULL AND "decidedAt">="submittedAt" AND "decisionNote" IS NOT NULL) OR
    ("status"='CANCELLED' AND (("revision"=2 AND "submittedAt" IS NULL) OR ("revision"=3 AND "submittedAt" IS NOT NULL)) AND "decidedByUserId" IS NOT NULL AND "decidedByUserId"="createdByUserId" AND "decidedAt" IS NOT NULL AND "decidedAt">=coalesce("submittedAt","createdAt") AND "decisionNote" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "stock_count_one_open" ON "WarehouseStockCount"("batchId","locationId") WHERE "status" IN ('OPEN','SUBMITTED');
CREATE INDEX "WarehouseStockCount_batchId_locationId_idx" ON "WarehouseStockCount"("batchId","locationId");
CREATE INDEX "WarehouseStockCount_createdAt_idx" ON "WarehouseStockCount"("createdAt");
CREATE INDEX "WarehouseStockCount_createdByUserId_idx" ON "WarehouseStockCount"("createdByUserId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT p.id,p.key,p.name,v."moduleId",'stock_count',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('warehouse-stock-count-view-31','warehouse.stock_count.view','مشاهده شمارش انبار','view'),
 ('warehouse-stock-count-create-31','warehouse.stock_count.create','ثبت شمارش انبار','create'),
 ('warehouse-stock-count-approve-31','warehouse.stock_count.approve','بررسی مستقل شمارش انبار','approve')
) AS p(id,key,name,action) WHERE v."key"='warehouse.stock.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.stock.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='stock_count' AND (p."key",p."action") IN (('warehouse.stock_count.view','view'),('warehouse.stock_count.create','create'),('warehouse.stock_count.approve','approve')))<>3 THEN RAISE EXCEPTION 'Stock count permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
