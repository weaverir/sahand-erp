BEGIN;
CREATE TYPE "ProductionMaintenanceStatus" AS ENUM ('OPEN','IN_PROGRESS','AWAITING_RELEASE','CLOSED');
CREATE TYPE "ProductionMaintenanceKind" AS ENUM ('CORRECTIVE','PREVENTIVE');
CREATE TABLE "ProductionMaintenanceTicket" (
 "id" TEXT PRIMARY KEY,
 "machineId" TEXT NOT NULL REFERENCES "ProductionMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "kind" "ProductionMaintenanceKind" NOT NULL,
 "status" "ProductionMaintenanceStatus" NOT NULL DEFAULT 'OPEN',
 "revision" INTEGER NOT NULL DEFAULT 1,
 "requestedByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "technicianUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 "closedAt" TIMESTAMP(3),
 CONSTRAINT "maintenance_ticket_state" CHECK ("revision">0 AND (("status"='OPEN' AND "technicianUserId" IS NULL) OR ("status"<>'OPEN' AND "technicianUserId" IS NOT NULL)) AND (("status"='CLOSED')=("closedAt" IS NOT NULL)))
);
CREATE UNIQUE INDEX "maintenance_one_open_per_machine" ON "ProductionMaintenanceTicket"("machineId") WHERE "status"<>'CLOSED';
CREATE INDEX "ProductionMaintenanceTicket_machineId_status_idx" ON "ProductionMaintenanceTicket"("machineId","status");
CREATE INDEX "ProductionMaintenanceTicket_status_createdAt_idx" ON "ProductionMaintenanceTicket"("status","createdAt");
CREATE TABLE "ProductionMaintenanceEvent" (
 "id" TEXT PRIMARY KEY,
 "ticketId" TEXT NOT NULL REFERENCES "ProductionMaintenanceTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "revision" INTEGER NOT NULL,
 "actorUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "action" TEXT NOT NULL,
 "note" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "maintenance_event_valid" CHECK ("revision">0 AND "action" IN ('REQUEST','START','COMPLETE','RETURN','RESET','RELEASE') AND length(trim("note")) BETWEEN 3 AND 1000)
);
CREATE UNIQUE INDEX "ProductionMaintenanceEvent_ticketId_revision_key" ON "ProductionMaintenanceEvent"("ticketId","revision");
CREATE INDEX "ProductionMaintenanceEvent_ticketId_actorUserId_idx" ON "ProductionMaintenanceEvent"("ticketId","actorUserId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT p.id,p.key,p.name,v."moduleId",'maintenance',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('production-maintenance-view-27','production.maintenance.view','مشاهده تعمیرات دستگاه','view'),
 ('production-maintenance-request-27','production.maintenance.request','ثبت خرابی و سرویس دستگاه','request'),
 ('production-maintenance-work-27','production.maintenance.work','انجام تعمیر دستگاه','work'),
 ('production-maintenance-release-27','production.maintenance.release','تأیید مستقل آزادسازی دستگاه','release')
) AS p(id,key,name,action) WHERE v."key"='production.work_order.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='production.work_order.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='maintenance' AND (p."key",p."action") IN (('production.maintenance.view','view'),('production.maintenance.request','request'),('production.maintenance.work','work'),('production.maintenance.release','release')))<>4 THEN RAISE EXCEPTION 'Maintenance permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
