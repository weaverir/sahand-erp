-- Independent exception permission. No role grants or operational data changes.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-workflow-recover-v1', 'correspondence.referral.workflow_recover', 'مدیریت استثناهای گردش', m.id, 'referral', 'workflow_recover'
FROM "Module" m WHERE m.key = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
