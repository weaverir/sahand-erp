BEGIN;
CREATE TABLE "ProductionUpstreamImpact" (
 "id" TEXT NOT NULL PRIMARY KEY,
 "handoffId" TEXT NOT NULL, "assignmentId" TEXT NOT NULL, "targetId" TEXT NOT NULL,
 "sourceHash" TEXT NOT NULL CHECK ("sourceHash" ~ '^[0-9a-f]{64}$'),
 "revision" INTEGER NOT NULL CHECK ("revision" BETWEEN 1 AND 1000),
 "mode" TEXT NOT NULL, "quantity" DECIMAL(18,4) NOT NULL,
 "downtimeId" TEXT, "status" TEXT NOT NULL DEFAULT 'PROPOSED',
 "note" TEXT NOT NULL, "proposedByUserId" TEXT NOT NULL,
 "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "reviewedByUserId" TEXT, "reviewedAt" TIMESTAMP(3), "decisionNote" TEXT,
 CHECK (("mode"='COUNT_LOSS' AND "quantity">0 AND trunc("quantity")="quantity" AND "downtimeId" IS NULL) OR ("mode"='NO_LOSS' AND "quantity"=0 AND "downtimeId" IS NULL) OR ("mode"='TIME_COVERED' AND "quantity"=0 AND "downtimeId" IS NOT NULL)),
 CHECK (("status"='PROPOSED' AND "reviewedByUserId" IS NULL AND "reviewedAt" IS NULL AND "decisionNote" IS NULL) OR ("status" IN ('APPROVED','REJECTED') AND "reviewedByUserId" IS NOT NULL AND "reviewedByUserId"<>"proposedByUserId" AND "reviewedAt" IS NOT NULL AND "reviewedAt">="proposedAt" AND "decisionNote" IS NOT NULL))
);
CREATE UNIQUE INDEX "ProductionUpstreamImpact_handoffId_revision_key" ON "ProductionUpstreamImpact"("handoffId","revision");
CREATE INDEX "ProductionUpstreamImpact_assignmentId_handoffId_idx" ON "ProductionUpstreamImpact"("assignmentId","handoffId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT x.id,x.key,x.name,p."moduleId",'performance.upstream',x.action FROM "Permission" p CROSS JOIN (VALUES
 ('production-upstream-manage-33f3b','production.performance.upstream.manage','ثبت اثر ضایعات ایستگاه قبلی','manage'),
 ('production-upstream-review-33f3b','production.performance.upstream.review','تأیید اثر ضایعات ایستگاه قبلی','review')
) AS x(id,key,name,action) WHERE p."key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='performance.upstream' AND ((p."key"='production.performance.upstream.manage' AND p."action"='manage') OR (p."key"='production.performance.upstream.review' AND p."action"='review'))) <> 2 THEN RAISE EXCEPTION 'Upstream impact permissions missing or inconsistent'; END IF;
END $$;
COMMIT;
