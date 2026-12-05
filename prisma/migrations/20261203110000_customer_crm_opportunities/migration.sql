CREATE TYPE "CustomerCrmOpportunityStage" AS ENUM ('LEAD', 'NEGOTIATION', 'QUOTED', 'DECISION', 'WON', 'LOST');
CREATE TABLE "CustomerCrmOpportunity" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "customerId" TEXT NOT NULL REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdById" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "estimatedAmount" DECIMAL(18,0) NOT NULL CHECK ("estimatedAmount" >= 0),
  "probability" INTEGER NOT NULL CHECK ("probability" BETWEEN 0 AND 100),
  "expectedOn" DATE,
  "stage" "CustomerCrmOpportunityStage" NOT NULL DEFAULT 'LEAD',
  "closureReason" TEXT,
  "closedAt" TIMESTAMP(3),
  "salesOrderId" TEXT REFERENCES "SalesOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCrmOpportunity_closed_check" CHECK (("stage" IN ('WON','LOST') AND "closedAt" IS NOT NULL AND "closureReason" IS NOT NULL) OR ("stage" NOT IN ('WON','LOST') AND "closedAt" IS NULL AND "closureReason" IS NULL)),
  CONSTRAINT "CustomerCrmOpportunity_order_check" CHECK ("salesOrderId" IS NULL OR "stage" = 'WON')
);
CREATE UNIQUE INDEX "CustomerCrmOpportunity_salesOrderId_key" ON "CustomerCrmOpportunity"("salesOrderId");
CREATE INDEX "CustomerCrmOpportunity_customerId_stage_updatedAt_idx" ON "CustomerCrmOpportunity"("customerId", "stage", "updatedAt");
CREATE INDEX "CustomerCrmOpportunity_stage_updatedAt_idx" ON "CustomerCrmOpportunity"("stage", "updatedAt");
CREATE INDEX "CustomerCrmOpportunity_createdById_idx" ON "CustomerCrmOpportunity"("createdById");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'crm_opportunity_' || v.action || '_20261203', 'sales.customer_opportunity.' || v.action, v.name, m."id", 'customer_opportunity', v.action, CURRENT_TIMESTAMP
FROM "Module" m CROSS JOIN (VALUES ('view','مشاهده فرصت‌های فروش'), ('create','ثبت فرصت فروش'), ('update','ویرایش و تعیین نتیجه فرصت فروش')) AS v(action,name)
WHERE m."key" = 'sales' ON CONFLICT DO NOTHING;
