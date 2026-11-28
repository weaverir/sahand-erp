-- Additive; existing task-independent correspondence and attendance are unchanged.
CREATE TYPE "OfficeTaskStatus" AS ENUM ('OPEN','IN_PROGRESS','SUBMITTED','COMPLETED','CANCELLED');
CREATE TYPE "OfficeTaskAction" AS ENUM ('CREATE','PROGRESS','SUBMIT','RETURN','APPROVE','CANCEL');
CREATE TABLE "OfficeTask" (
 "id" TEXT PRIMARY KEY, "title" TEXT NOT NULL, "description" TEXT NOT NULL,
 "priority" "CorrespondencePriority" NOT NULL DEFAULT 'NORMAL', "status" "OfficeTaskStatus" NOT NULL DEFAULT 'OPEN',
 "progress" INTEGER NOT NULL DEFAULT 0, "version" INTEGER NOT NULL DEFAULT 0,
 "creatorUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "creatorAssignmentId" TEXT NOT NULL REFERENCES "EmployeeAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "targetUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "targetAssignmentId" TEXT NOT NULL REFERENCES "EmployeeAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "creatorName" TEXT NOT NULL, "targetName" TEXT NOT NULL, "targetUnit" TEXT NOT NULL,
 "letterId" TEXT REFERENCES "CorrespondenceLetter"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "dueAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "OfficeTask_distinct_actors" CHECK ("creatorUserId" <> "targetUserId"),
 CONSTRAINT "OfficeTask_progress_check" CHECK ("progress" BETWEEN 0 AND 100 AND "version" >= 0 AND ("status" NOT IN ('SUBMITTED','COMPLETED') OR "progress" = 100) AND ("status" NOT IN ('OPEN','IN_PROGRESS') OR "progress" < 100))
);
CREATE TABLE "OfficeTaskEvent" (
 "id" TEXT PRIMARY KEY, "taskId" TEXT NOT NULL REFERENCES "OfficeTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "actorName" TEXT NOT NULL, "action" "OfficeTaskAction" NOT NULL, "status" "OfficeTaskStatus" NOT NULL,
 "progress" INTEGER NOT NULL, "version" INTEGER NOT NULL, "note" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "OfficeTaskEvent_progress_check" CHECK ("progress" BETWEEN 0 AND 100 AND "version" >= 0)
);
CREATE INDEX "OfficeTask_creatorUserId_status_idx" ON "OfficeTask"("creatorUserId","status");
CREATE INDEX "OfficeTask_targetUserId_status_idx" ON "OfficeTask"("targetUserId","status");
CREATE INDEX "OfficeTask_status_dueAt_idx" ON "OfficeTask"("status","dueAt");
CREATE INDEX "OfficeTask_letterId_idx" ON "OfficeTask"("letterId");
CREATE UNIQUE INDEX "OfficeTaskEvent_taskId_version_key" ON "OfficeTaskEvent"("taskId","version");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'office-task-v1-' || v.action, 'correspondence.task.' || v.action, v.name, m."id", 'task', v.action
FROM "Module" m CROSS JOIN (VALUES ('view','مشاهده وظایف'),('create','صدور وظیفه'),('update','گزارش اجرای وظیفه'),('review','بررسی نتیجه وظیفه'),('oversight','نظارت سراسری وظایف')) AS v(action,name)
WHERE m."key"='correspondence' ON CONFLICT ("key") DO NOTHING;
INSERT INTO "RolePermission" ("id","roleId","permissionId","isAllowed","scope","updatedAt")
SELECT 'office-task-hr-v1-' || p."action", r."id", p."id", true, 'ALL', CURRENT_TIMESTAMP
FROM "Role" r CROSS JOIN "Permission" p WHERE r."key"='hr_manager' AND p."key" IN ('correspondence.task.view','correspondence.task.oversight')
ON CONFLICT ("roleId","permissionId") DO NOTHING;
