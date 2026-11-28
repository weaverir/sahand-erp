BEGIN;
-- A dedicated permission for read-only production planning scenarios.
-- No automatic role grant, attendance/payroll writes or schema changes.
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-aps-view-26','production.aps.view','مشاهده پیش‌نمایش برنامه تولید',"moduleId",'aps','view' FROM "Permission" WHERE "key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."key"='production.aps.view' AND p."resource"='aps' AND p."action"='view') THEN
    RAISE EXCEPTION 'Production permission catalog missing or inconsistent';
  END IF;
END $$;
COMMIT;
