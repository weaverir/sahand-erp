-- Independent wake-up journal. No triggers, no changes to operational tables.
CREATE TABLE "NotificationOutboxState" (
  "id" INTEGER NOT NULL PRIMARY KEY CHECK ("id" = 1),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "NotificationOutboxState" ("id") VALUES (1);
CREATE TABLE "NotificationOutbox" (
  "sequence" BIGSERIAL NOT NULL PRIMARY KEY,
  "source" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationOutbox_source_check" CHECK ("source" IN ('LETTER','TASK','LEAVE_SUBMITTED','LEAVE_DECIDED','LEAVE_CANCELLED','AUDIT'))
);
CREATE UNIQUE INDEX "NotificationOutbox_source_sourceId_key" ON "NotificationOutbox" ("source", "sourceId");
