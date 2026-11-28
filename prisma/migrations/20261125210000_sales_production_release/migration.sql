BEGIN;
CREATE TABLE "SalesProductionRelease" (
  "salesOrderId" TEXT PRIMARY KEY REFERENCES "SalesProductionReview"("salesOrderId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "note" TEXT NOT NULL CHECK (char_length(btrim("note")) BETWEEN 3 AND 1000),
  "evidence" JSONB NOT NULL CHECK (jsonb_typeof("evidence") = 'object'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SalesProductionRelease_createdAt_idx" ON "SalesProductionRelease"("createdAt");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-sales-release-33b','production.sales_review.release','تأیید تولید و رزرو مواد سفارش',"moduleId",'sales_review','release'
FROM "Permission" WHERE "key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND p."moduleId"=v."moduleId" WHERE p."key"='production.sales_review.release' AND p."resource"='sales_review' AND p."action"='release') THEN
   RAISE EXCEPTION 'Sales production release permission missing';
 END IF;
END $$;
COMMIT;
