CREATE TYPE "StockProductionRequestStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED');
CREATE TABLE "StockProductionRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "itemId" TEXT NOT NULL REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "sku" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" BETWEEN 1 AND 2000),
  "requestedDate" DATE,
  "reason" TEXT NOT NULL,
  "status" "StockProductionRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewedById" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StockProductionRequest_review_check" CHECK (("status" = 'SUBMITTED' AND "reviewedById" IS NULL AND "reviewNote" IS NULL AND "reviewedAt" IS NULL) OR ("status" <> 'SUBMITTED' AND "reviewedById" IS NOT NULL AND "reviewedById" <> "createdById" AND "reviewNote" IS NOT NULL AND "reviewedAt" IS NOT NULL))
);
CREATE INDEX "StockProductionRequest_status_updatedAt_idx" ON "StockProductionRequest"("status", "updatedAt");
CREATE INDEX "StockProductionRequest_itemId_idx" ON "StockProductionRequest"("itemId");
CREATE INDEX "StockProductionRequest_createdById_idx" ON "StockProductionRequest"("createdById");
CREATE INDEX "StockProductionRequest_reviewedById_idx" ON "StockProductionRequest"("reviewedById");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'stock_prod_req_' || v.module_key || '_' || v.action || '_20261205', v.module_key || '.stock_production_request.' || v.action, v.name, m."id", 'stock_production_request', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('sales','view','مشاهده درخواست‌های تولید مازاد'),('sales','create','ثبت درخواست تولید مازاد'),('production','view','مشاهده کارتابل تولید مازاد'),('production','review','تأیید یا رد درخواست تولید مازاد')) AS v(module_key,action,name)
JOIN "Module" m ON m."key"=v.module_key ON CONFLICT DO NOTHING;
