BEGIN;
-- A dedicated permission for individually attributable, read-only operational evidence.
-- No automatic role grant, attendance/payroll writes or schema changes.
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'production-performance-view-24','production.performance.view','مشاهده گزارش عملکرد اپراتورهای تولید',"moduleId",'performance','view' FROM "Permission" WHERE "key"='production.work_order.view'
ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."key"='production.performance.view' AND p."resource"='performance' AND p."action"='view') THEN
    RAISE EXCEPTION 'Production permission catalog missing or inconsistent';
  END IF;
END $$;
COMMIT;
