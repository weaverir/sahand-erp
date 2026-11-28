BEGIN;
CREATE TABLE "ProductionApsBaseline" (
  "id" TEXT PRIMARY KEY,
  "workOrderId" TEXT NOT NULL REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "approvedByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "note" TEXT NOT NULL CHECK (char_length(btrim("note")) BETWEEN 3 AND 1000),
  "token" TEXT NOT NULL CHECK ("token" ~ '^[a-f0-9]{64}$'),
  "firstAt" TIMESTAMP(3) NOT NULL,
  "finishAt" TIMESTAMP(3) NOT NULL,
  "evidence" JSONB NOT NULL CHECK (jsonb_typeof("evidence") = 'object'),
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "revokeNote" TEXT,
  CONSTRAINT "aps_baseline_dates" CHECK ("firstAt" > "approvedAt" AND "finishAt" > "firstAt"),
  CONSTRAINT "aps_baseline_revocation" CHECK (("revokedAt" IS NULL AND "revokedByUserId" IS NULL AND "revokeNote" IS NULL) OR ("revokedAt" IS NOT NULL AND "revokedAt" >= "approvedAt" AND "revokedByUserId" IS NOT NULL AND "revokeNote" IS NOT NULL AND char_length(btrim("revokeNote")) BETWEEN 3 AND 1000))
);
CREATE UNIQUE INDEX "aps_baseline_one_active" ON "ProductionApsBaseline"("workOrderId") WHERE "revokedAt" IS NULL;
CREATE INDEX "ProductionApsBaseline_workOrderId_approvedAt_idx" ON "ProductionApsBaseline"("workOrderId", "approvedAt");
CREATE INDEX "ProductionApsBaseline_revokedAt_firstAt_finishAt_idx" ON "ProductionApsBaseline"("revokedAt", "firstAt", "finishAt");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-aps-approve-33d3a','production.aps.approve','ثبت و ابطال نسخه مصوب برنامه تولید',"moduleId",'aps','approve' FROM "Permission" WHERE "key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND p."moduleId"=v."moduleId" WHERE p."key"='production.aps.approve' AND p."resource"='aps' AND p."action"='approve') THEN RAISE EXCEPTION 'APS approval permission missing'; END IF;
END $$;
COMMIT;
