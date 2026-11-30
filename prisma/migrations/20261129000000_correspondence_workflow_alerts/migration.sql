-- Explicit opt-in only; no grants or changes to existing operational data.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-workflow-alert-v1', 'correspondence.referral.workflow_alert', 'دریافت هشدار نظارتی گردش', m.id, 'referral', 'workflow_alert'
FROM "Module" m WHERE m.key = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
