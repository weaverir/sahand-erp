BEGIN;
CREATE TYPE "ProductionFinishedReceiptStatus" AS ENUM ('REQUESTED','REJECTED','RECEIVED','APPROVED','BLOCKED');
CREATE TABLE "ProductionFinishedReceipt" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "kitId" TEXT NOT NULL,
 "finalHandoffId" TEXT NOT NULL,
 "revision" INTEGER NOT NULL,
 "itemId" TEXT NOT NULL,
 "destinationLocationId" TEXT NOT NULL,
 "quantity" DECIMAL(18,4) NOT NULL,
 "status" "ProductionFinishedReceiptStatus" NOT NULL DEFAULT 'REQUESTED',
 "batchId" TEXT,
 "requestedByUserId" TEXT NOT NULL,
 "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "requestNote" TEXT NOT NULL,
 "receivedByUserId" TEXT,
 "receivedAt" TIMESTAMP(3),
 "receiptNote" TEXT,
 "inspectedByUserId" TEXT,
 "inspectedAt" TIMESTAMP(3),
 "qualityNote" TEXT,
 CONSTRAINT "finished_quantity_positive" CHECK ("quantity" > 0 AND "quantity" = trunc("quantity") AND "revision" > 0),
 CONSTRAINT "finished_receipt_state" CHECK (
 ("status"='REQUESTED' AND "batchId" IS NULL AND "receivedByUserId" IS NULL AND "receivedAt" IS NULL AND "inspectedByUserId" IS NULL AND "inspectedAt" IS NULL) OR
 ("status"='REJECTED' AND "batchId" IS NULL AND "receivedByUserId" IS NOT NULL AND "receivedAt" IS NOT NULL AND "inspectedByUserId" IS NULL AND "inspectedAt" IS NULL) OR
 ("status"='RECEIVED' AND "batchId" IS NOT NULL AND "receivedByUserId" IS NOT NULL AND "receivedAt" IS NOT NULL AND "inspectedByUserId" IS NULL AND "inspectedAt" IS NULL) OR
 ("status" IN ('APPROVED','BLOCKED') AND "batchId" IS NOT NULL AND "receivedByUserId" IS NOT NULL AND "receivedAt" IS NOT NULL AND "inspectedByUserId" IS NOT NULL AND "inspectedAt" IS NOT NULL)),
 CONSTRAINT "finished_independent_actors" CHECK (("receivedByUserId" IS NULL OR "receivedByUserId" <> "requestedByUserId") AND ("inspectedByUserId" IS NULL OR ("inspectedByUserId" <> "requestedByUserId" AND "inspectedByUserId" <> "receivedByUserId")))
);
CREATE UNIQUE INDEX "ProductionFinishedReceipt_kitId_revision_key" ON "ProductionFinishedReceipt"("kitId","revision");
CREATE UNIQUE INDEX "ProductionFinishedReceipt_batchId_key" ON "ProductionFinishedReceipt"("batchId");
CREATE UNIQUE INDEX "finished_one_active_per_kit" ON "ProductionFinishedReceipt"("kitId") WHERE "status" <> 'REJECTED';
CREATE INDEX "ProductionFinishedReceipt_status_requestedAt_idx" ON "ProductionFinishedReceipt"("status","requestedAt");
CREATE INDEX "ProductionFinishedReceipt_destinationLocationId_status_idx" ON "ProductionFinishedReceipt"("destinationLocationId","status");
CREATE UNIQUE INDEX "finished_one_stock_posting" ON "StockMovement"("referenceId") WHERE "referenceType"='ProductionFinishedReceipt' AND "movementType"='PRODUCTION_OUTPUT';
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "MaterialIssueKit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_finalHandoffId_fkey" FOREIGN KEY ("finalHandoffId") REFERENCES "ProductionStationHandoff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_destinationLocationId_fkey" FOREIGN KEY ("destinationLocationId") REFERENCES "StockLocation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_receivedByUserId_fkey" FOREIGN KEY ("receivedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionFinishedReceipt" ADD CONSTRAINT "ProductionFinishedReceipt_inspectedByUserId_fkey" FOREIGN KEY ("inspectedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action") SELECT 'production-finished-request-25','production.finished_receipt.request','درخواست تحویل محصول نهایی',"moduleId",'finished_receipt','request' FROM "Permission" WHERE "key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."key"='production.finished_receipt.request' AND p."resource"='finished_receipt' AND p."action"='request') THEN RAISE EXCEPTION 'Finished receipt permission missing'; END IF; END $$;
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action") SELECT 'production-finished-receive-25','production.finished_receipt.receive','دریافت محصول نهایی در انبار',"moduleId",'finished_receipt','receive' FROM "Permission" WHERE "key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."key"='production.finished_receipt.receive' AND p."resource"='finished_receipt' AND p."action"='receive') THEN RAISE EXCEPTION 'Finished receipt permission missing'; END IF; END $$;
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action") SELECT 'production-finished-quality-25','production.finished_receipt.quality','تصمیم مستقل کیفیت محصول نهایی',"moduleId",'finished_receipt','quality' FROM "Permission" WHERE "key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."key"='production.finished_receipt.quality' AND p."resource"='finished_receipt' AND p."action"='quality') THEN RAISE EXCEPTION 'Finished receipt permission missing'; END IF; END $$;
COMMIT;
