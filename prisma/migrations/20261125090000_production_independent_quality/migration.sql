BEGIN;
CREATE TYPE "ProductionQcMethod" AS ENUM ('FULL','SAMPLE');
ALTER TABLE "RoutingStep" ADD COLUMN "independentQcRequired" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "ProductionQualityPlan" (
 "routingStepId" TEXT PRIMARY KEY, "required" BOOLEAN NOT NULL, "method" "ProductionQcMethod" NOT NULL,
 "minimumSample" DECIMAL(18,4), "criteria" TEXT NOT NULL, "inspectionStation" TEXT NOT NULL,
 "createdByUserId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionQualityPlan_sample_check" CHECK (("method"='FULL' AND "minimumSample" IS NULL) OR ("method"='SAMPLE' AND "minimumSample" IS NOT NULL AND "minimumSample">0)),
 CONSTRAINT "ProductionQualityPlan_routingStepId_fkey" FOREIGN KEY ("routingStepId") REFERENCES "RoutingStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionQualityPlan_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "ProductionQualityInspection" (
 "id" TEXT PRIMARY KEY, "handoffId" TEXT NOT NULL, "planStepId" TEXT NOT NULL, "revision" INTEGER NOT NULL,
 "inspectorUserId" TEXT NOT NULL, "method" "ProductionQcMethod" NOT NULL,
 "proposedGood" DECIMAL(18,4) NOT NULL, "proposedRejected" DECIMAL(18,4) NOT NULL,
 "inspected" DECIMAL(18,4) NOT NULL, "passed" DECIMAL(18,4) NOT NULL, "rework" DECIMAL(18,4) NOT NULL, "scrap" DECIMAL(18,4) NOT NULL,
 "released" BOOLEAN NOT NULL, "notes" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "ProductionQualityInspection_counts_check" CHECK ("revision">0 AND "proposedGood">0 AND "proposedRejected">=0 AND "inspected">0 AND "inspected"<="proposedGood" AND "passed">=0 AND "rework">=0 AND "scrap">=0 AND "passed"+"rework"+"scrap"="inspected" AND ("method"<>'FULL' OR "inspected"="proposedGood") AND "released"=("rework"=0 AND "scrap"=0)),
 CONSTRAINT "ProductionQualityInspection_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "ProductionStationHandoff"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionQualityInspection_planStepId_fkey" FOREIGN KEY ("planStepId") REFERENCES "ProductionQualityPlan"("routingStepId") ON DELETE RESTRICT ON UPDATE CASCADE,
 CONSTRAINT "ProductionQualityInspection_inspectorUserId_fkey" FOREIGN KEY ("inspectorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ProductionQualityInspection_handoffId_revision_key" ON "ProductionQualityInspection"("handoffId","revision");
CREATE INDEX "ProductionQualityInspection_planStepId_idx" ON "ProductionQualityInspection"("planStepId");
-- Register separate decision permissions; do not assign them to any role automatically.
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-qc-inspect-22d','production.quality.approve','تأیید مستقل کنترل کیفیت تولید',"moduleId",'quality','approve' FROM "Permission" WHERE "key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-qc-plan-22d','production.quality.plan.approve','تعریف طرح کنترل کیفیت تولید',"moduleId",'quality_plan','approve' FROM "Permission" WHERE "key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN IF (SELECT COUNT(*) FROM "Permission" WHERE "key" IN ('production.quality.approve','production.quality.plan.approve')) <> 2 THEN RAISE EXCEPTION 'Production permission catalog missing'; END IF; END $$;
COMMIT;
