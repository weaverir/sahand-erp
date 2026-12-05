CREATE TYPE "CustomerCrmFollowUpStatus" AS ENUM ('OPEN', 'COMPLETED', 'CANCELLED');
CREATE TYPE "CustomerCrmFollowUpEventAction" AS ENUM ('CREATE', 'RESCHEDULE', 'COMPLETE', 'CANCEL');

CREATE TABLE "CustomerCrmFollowUp" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "activityId" TEXT,
    "requestId" TEXT NOT NULL,
    "assignedToId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "completedById" TEXT,
    "title" TEXT NOT NULL,
    "notes" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "status" "CustomerCrmFollowUpStatus" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 1,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerCrmFollowUp_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerCrmFollowUpEvent" (
    "id" TEXT NOT NULL,
    "followUpId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "action" "CustomerCrmFollowUpEventAction" NOT NULL,
    "fromDueOn" DATE,
    "toDueOn" DATE,
    "note" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CustomerCrmFollowUpEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerCrmFollowUp_activityId_key" ON "CustomerCrmFollowUp"("activityId");
CREATE UNIQUE INDEX "CustomerCrmFollowUp_requestId_key" ON "CustomerCrmFollowUp"("requestId");
CREATE INDEX "CustomerCrmFollowUp_assignedToId_status_dueOn_id_idx" ON "CustomerCrmFollowUp"("assignedToId", "status", "dueOn", "id");
CREATE INDEX "CustomerCrmFollowUp_customerId_status_dueOn_idx" ON "CustomerCrmFollowUp"("customerId", "status", "dueOn");
CREATE INDEX "CustomerCrmFollowUp_dueOn_status_idx" ON "CustomerCrmFollowUp"("dueOn", "status");
CREATE UNIQUE INDEX "CustomerCrmFollowUpEvent_followUpId_version_key" ON "CustomerCrmFollowUpEvent"("followUpId", "version");
CREATE INDEX "CustomerCrmFollowUpEvent_followUpId_createdAt_id_idx" ON "CustomerCrmFollowUpEvent"("followUpId", "createdAt", "id");

ALTER TABLE "CustomerCrmFollowUp"
  ADD CONSTRAINT "CustomerCrmFollowUp_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCrmFollowUp_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "CustomerCrmActivity"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCrmFollowUp_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCrmFollowUp_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCrmFollowUp_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerCrmFollowUpEvent"
  ADD CONSTRAINT "CustomerCrmFollowUpEvent_followUpId_fkey" FOREIGN KEY ("followUpId") REFERENCES "CustomerCrmFollowUp"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerCrmFollowUpEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill existing CRM-04 activity follow-up dates. The activity creator owns
-- the reminder; no customer assignment or commercial order field is modified.
INSERT INTO "CustomerCrmFollowUp" (
  "id", "customerId", "activityId", "requestId", "assignedToId", "createdById",
  "title", "notes", "dueOn", "status", "version", "createdAt", "updatedAt"
)
SELECT
  'crm-followup-' || a."id",
  a."customerId",
  a."id",
  'activity:' || a."id",
  a."createdById",
  a."createdById",
  a."subject",
  a."notes",
  a."followUpOn",
  'OPEN'::"CustomerCrmFollowUpStatus",
  1,
  a."createdAt",
  a."createdAt"
FROM "CustomerCrmActivity" a
WHERE a."outcome" = 'FOLLOW_UP'::"CustomerCrmActivityOutcome"
  AND a."followUpOn" IS NOT NULL
ON CONFLICT DO NOTHING;

INSERT INTO "CustomerCrmFollowUpEvent" (
  "id", "followUpId", "actorUserId", "action", "fromDueOn", "toDueOn", "note", "version", "createdAt"
)
SELECT
  'crm-followup-event-' || f."id",
  f."id",
  f."createdById",
  'CREATE'::"CustomerCrmFollowUpEventAction",
  NULL,
  f."dueOn",
  'پیگیری از سابقه ارتباطات قبلی ایجاد شد.',
  1,
  f."createdAt"
FROM "CustomerCrmFollowUp" f
ON CONFLICT DO NOTHING;

-- Register permissions without granting them to ordinary roles.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'crm_followup_view_20261203', 'sales.customer_followup.view', 'مشاهده کارتابل پیگیری مشتریان', m."id", 'customer_followup', 'view', CURRENT_TIMESTAMP
FROM "Module" m WHERE m."key" = 'sales'
ON CONFLICT DO NOTHING;

INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'crm_followup_update_20261203', 'sales.customer_followup.update', 'تغییر وضعیت و موعد پیگیری مشتریان', m."id", 'customer_followup', 'update', CURRENT_TIMESTAMP
FROM "Module" m WHERE m."key" = 'sales'
ON CONFLICT DO NOTHING;
