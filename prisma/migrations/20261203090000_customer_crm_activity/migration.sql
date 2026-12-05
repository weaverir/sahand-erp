BEGIN;
CREATE TYPE "CustomerCrmActivityType" AS ENUM ('CALL_IN', 'CALL_OUT', 'MEETING', 'ONLINE_MEETING', 'MESSAGE', 'NEGOTIATION', 'OTHER');
CREATE TYPE "CustomerCrmActivityOutcome" AS ENUM ('COMPLETED', 'FOLLOW_UP', 'NO_RESPONSE', 'NOT_INTERESTED');
CREATE TABLE "CustomerCrmActivity" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "type" "CustomerCrmActivityType" NOT NULL,
  "outcome" "CustomerCrmActivityOutcome" NOT NULL,
  "subject" TEXT NOT NULL,
  "notes" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "followUpOn" DATE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCrmActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCrmActivity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmActivity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmActivity_followup_check" CHECK (("outcome" <> 'FOLLOW_UP') OR "followUpOn" IS NOT NULL)
);
CREATE UNIQUE INDEX "CustomerCrmActivity_requestId_key" ON "CustomerCrmActivity"("requestId");
CREATE INDEX "CustomerCrmActivity_customerId_occurredAt_id_idx" ON "CustomerCrmActivity"("customerId", "occurredAt", "id");
CREATE INDEX "CustomerCrmActivity_createdById_occurredAt_idx" ON "CustomerCrmActivity"("createdById", "occurredAt");
CREATE INDEX "CustomerCrmActivity_followUpOn_idx" ON "CustomerCrmActivity"("followUpOn");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'crm-activity-view-v1', 'sales.customer_activity.view', 'مشاهده ارتباطات مشتریان', m."id", 'customer_activity', 'view' FROM "Module" m WHERE m."key" = 'sales' ON CONFLICT ("key") DO NOTHING;
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'crm-activity-create-v1', 'sales.customer_activity.create', 'ثبت ارتباط با مشتری', m."id", 'customer_activity', 'create' FROM "Module" m WHERE m."key" = 'sales' ON CONFLICT ("key") DO NOTHING;
COMMIT;
