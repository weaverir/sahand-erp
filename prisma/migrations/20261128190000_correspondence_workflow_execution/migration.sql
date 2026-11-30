-- Opt-in execution of published sequential workflows. Existing letters are unchanged.
ALTER TABLE "CorrespondenceLetter" ADD COLUMN "workflowPlan" JSONB,
 ADD COLUMN "workflowStep" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "workflowDueAt" TIMESTAMP(3);
ALTER TYPE "CorrespondenceAction" ADD VALUE 'WORKFLOW_STAGE_COMPLETED';
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT p.id, p.key, p.name, m.id, 'referral', p.action
FROM "Module" m CROSS JOIN (VALUES
 ('office-workflow-use-v1', 'correspondence.referral.workflow_use', 'استفاده از الگوی منتشرشده', 'workflow_use'),
 ('office-workflow-step-v1', 'correspondence.referral.workflow_step', 'انجام مرحله الزامی گردش', 'workflow_step')
) AS p(id,key,name,action) WHERE m.key = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
