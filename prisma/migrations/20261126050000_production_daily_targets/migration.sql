BEGIN;
CREATE TABLE "ProductionDailyTarget" (
  "id" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 1000),
  "operatorUserId" TEXT NOT NULL,
  "machineId" TEXT NOT NULL,
  "routingStepId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "workShiftId" TEXT NOT NULL,
  "workDate" DATE NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL CHECK ("endsAt" > "startsAt"),
  "outputUnit" "UnitOfMeasure" NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL CHECK ("quantity" > 0),
  "plannedMinutes" INTEGER NOT NULL CHECK ("plannedMinutes" BETWEEN 1 AND 960),
  "segments" JSONB NOT NULL,
  "note" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "operatorName" TEXT NOT NULL,
  "machineName" TEXT NOT NULL,
  "operationName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductionDailyTarget_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductionDailyTarget_assignmentId_revision_key" ON "ProductionDailyTarget"("assignmentId", "revision");
CREATE INDEX "ProductionDailyTarget_workDate_operatorUserId_idx" ON "ProductionDailyTarget"("workDate", "operatorUserId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT x.id,x.key,x.name,p."moduleId",'performance.target',x.action FROM "Permission" p CROSS JOIN (VALUES
  ('production-daily-target-view-33f1','production.performance.target.view','مشاهده اهداف روزانه تولید','view'),
  ('production-daily-target-manage-33f1','production.performance.target.manage','ثبت اهداف روزانه تولید','manage')
) AS x(id,key,name,action) WHERE p."key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
  IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='performance.target' AND ((p."key"='production.performance.target.view' AND p."action"='view') OR (p."key"='production.performance.target.manage' AND p."action"='manage'))) <> 2 THEN
    RAISE EXCEPTION 'Production target permissions missing or inconsistent';
  END IF;
END $$;
COMMIT;
