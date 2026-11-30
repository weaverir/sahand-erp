-- Additive correction workflow. Existing letters are not awaiting revision.
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REVISION_REQUESTED';
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REVISION_SUBMITTED';
ALTER TABLE "CorrespondenceLetter" ADD COLUMN "revisionPending" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CorrespondenceHistory" ADD COLUMN "revisionSnapshot" JSONB;
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-request-revision-v1', 'correspondence.referral.request_revision', 'درخواست اصلاح نامه', "id", 'referral', 'request_revision'
FROM "Module" WHERE "key" = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
