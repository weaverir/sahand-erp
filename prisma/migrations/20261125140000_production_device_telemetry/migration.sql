BEGIN;
CREATE TYPE "ProductionDeviceObservedState" AS ENUM ('RUNNING','IDLE','FAULT','UNKNOWN');
CREATE TABLE "ProductionDeviceTelemetry" (
  "machineId" TEXT PRIMARY KEY REFERENCES "ProductionMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "enabled" BOOLEAN NOT NULL,
  "revision" INTEGER NOT NULL,
  "tokenHash" TEXT,
  "lastSequence" INTEGER,
  "observedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "state" "ProductionDeviceObservedState",
  "counter" INTEGER,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "device_telemetry_credential" CHECK ("revision" BETWEEN 1 AND 2147483646 AND (("enabled" AND "tokenHash" IS NOT NULL AND "tokenHash" ~ '^[a-f0-9]{64}$') OR (NOT "enabled" AND "tokenHash" IS NULL))),
  CONSTRAINT "device_telemetry_observation" CHECK (("lastSequence" IS NULL AND "observedAt" IS NULL AND "receivedAt" IS NULL AND "state" IS NULL AND "counter" IS NULL) OR ("enabled" AND "lastSequence" IS NOT NULL AND "lastSequence" BETWEEN 1 AND 2147483646 AND "observedAt" IS NOT NULL AND "receivedAt" IS NOT NULL AND "state" IS NOT NULL AND ("counter" IS NULL OR "counter" BETWEEN 0 AND 2147483646)))
);
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT p.id,p.key,p.name,v."moduleId",'telemetry',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('production-telemetry-view-28','production.telemetry.view','مشاهده داده گزارش‌شده دستگاه','view'),
 ('production-telemetry-configure-28','production.telemetry.configure','مدیریت اتصال و کلید دستگاه','configure')
) AS p(id,key,name,action) WHERE v."key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='telemetry' AND (p."key",p."action") IN (('production.telemetry.view','view'),('production.telemetry.configure','configure')))<>2 THEN RAISE EXCEPTION 'Telemetry permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
