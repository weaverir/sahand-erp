BEGIN;
CREATE TYPE "SalesProductionStage" AS ENUM ('SALES_PENDING','SALES_REJECTED','PRODUCTION_PENDING','SCHEDULE_PROPOSED','PRODUCTION_RETURNED');
CREATE TABLE "SalesProductionReview" (
  "salesOrderId" TEXT PRIMARY KEY REFERENCES "SalesOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "stage" "SalesProductionStage" NOT NULL DEFAULT 'SALES_PENDING',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "salesActorId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "salesAt" TIMESTAMP(3), "salesNote" TEXT,
  "productionActorId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "productionAt" TIMESTAMP(3), "productionNote" TEXT,
  "proposedStart" DATE, "proposedDelivery" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_review_state" CHECK (
    ("stage"='SALES_PENDING' AND "revision"=1 AND "salesActorId" IS NULL AND "salesAt" IS NULL AND "salesNote" IS NULL)
    OR ((("stage" IN ('SALES_REJECTED','PRODUCTION_PENDING') AND "revision"=2) OR ("stage" IN ('SCHEDULE_PROPOSED','PRODUCTION_RETURNED') AND "revision"=3)) AND "salesActorId" IS NOT NULL AND "salesActorId"<>"createdByUserId" AND "salesAt" IS NOT NULL AND "salesAt">="createdAt" AND "salesNote" IS NOT NULL AND char_length(btrim("salesNote")) BETWEEN 3 AND 1000)
  ),
  CONSTRAINT "production_review_state" CHECK (
    ("stage" IN ('SALES_PENDING','SALES_REJECTED','PRODUCTION_PENDING') AND "revision" IN (1,2) AND "productionActorId" IS NULL AND "productionAt" IS NULL AND "productionNote" IS NULL)
    OR ("stage" IN ('SCHEDULE_PROPOSED','PRODUCTION_RETURNED') AND "revision"=3 AND "productionActorId" IS NOT NULL AND "productionActorId"<>"createdByUserId" AND "productionActorId"<>"salesActorId" AND "productionAt" IS NOT NULL AND "productionAt">="salesAt" AND "productionNote" IS NOT NULL AND char_length(btrim("productionNote")) BETWEEN 3 AND 1000)
  ),
  CONSTRAINT "sales_review_dates" CHECK (
    ("stage"='SCHEDULE_PROPOSED' AND "proposedStart" IS NOT NULL AND "proposedDelivery" IS NOT NULL AND "proposedStart"<="proposedDelivery")
    OR ("stage"<>'SCHEDULE_PROPOSED' AND "proposedStart" IS NULL AND "proposedDelivery" IS NULL)
  )
);
CREATE INDEX "SalesProductionReview_stage_createdAt_idx" ON "SalesProductionReview"("stage","createdAt");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT p.id,p.key,p.name,v."moduleId",'sales_review',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('production-sales-review-view-33','production.sales_review.view','مشاهده سفارش ورودی تولید','view'),
 ('production-sales-review-approve-33','production.sales_review.approve','بررسی اولیه سفارش ورودی تولید','approve')
) AS p(id,key,name,action) WHERE v."key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND p."moduleId"=v."moduleId" WHERE p."resource"='sales_review' AND (p."key",p."action") IN (('production.sales_review.view','view'),('production.sales_review.approve','approve')))<>2 THEN RAISE EXCEPTION 'Sales review permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
