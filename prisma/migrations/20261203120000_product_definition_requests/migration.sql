CREATE TYPE "ProductDefinitionRequestStatus" AS ENUM ('SUBMITTED', 'IN_REVIEW', 'COMPLETED', 'REJECTED');
CREATE TABLE "ProductDefinitionRequest" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "title" TEXT NOT NULL,
  "specification" TEXT NOT NULL,
  "targetItemId" TEXT REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "targetSku" TEXT,
  "resolvedItemId" TEXT REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "status" "ProductDefinitionRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewedById" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductDefinitionRequest_target_check" CHECK (("targetItemId" IS NULL) = ("targetSku" IS NULL)),
  CONSTRAINT "ProductDefinitionRequest_result_check" CHECK (("status" = 'COMPLETED') = ("resolvedItemId" IS NOT NULL)),
  CONSTRAINT "ProductDefinitionRequest_same_item_check" CHECK ("resolvedItemId" IS NULL OR "targetItemId" IS NULL OR "resolvedItemId" = "targetItemId"),
  CONSTRAINT "ProductDefinitionRequest_review_check" CHECK (("status" = 'SUBMITTED' AND "reviewedById" IS NULL AND "reviewNote" IS NULL AND "reviewedAt" IS NULL) OR ("status" <> 'SUBMITTED' AND "reviewedById" IS NOT NULL AND "reviewedById" <> "createdById" AND "reviewNote" IS NOT NULL AND "reviewedAt" IS NOT NULL))
);
CREATE INDEX "ProductDefinitionRequest_status_updatedAt_idx" ON "ProductDefinitionRequest"("status", "updatedAt");
CREATE INDEX "ProductDefinitionRequest_createdById_idx" ON "ProductDefinitionRequest"("createdById");
CREATE INDEX "ProductDefinitionRequest_targetItemId_idx" ON "ProductDefinitionRequest"("targetItemId");
CREATE INDEX "ProductDefinitionRequest_resolvedItemId_idx" ON "ProductDefinitionRequest"("resolvedItemId");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'product_request_' || v.module_key || '_' || v.action || '_20261203', v.module_key || '.product_request.' || v.action, v.name, m."id", 'product_request', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('sales','view','مشاهده درخواست‌های تعریف محصول'),('sales','create','ثبت درخواست تعریف محصول'),('production','view','مشاهده درخواست‌های فنی محصول'),('production','review','بررسی و تعیین تکلیف درخواست فنی محصول')) AS v(module_key,action,name)
JOIN "Module" m ON m."key"=v.module_key ON CONFLICT DO NOTHING;
