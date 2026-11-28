-- Additive: no existing letters, approvals, or ledger entries are changed.
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REFERRED';
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REPLIED';
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-oversight-view-v1', 'correspondence.oversight.view', 'نظارت سراسری مکاتبات', "id", 'oversight', 'view'
FROM "Module" WHERE "key" = 'correspondence' ON CONFLICT ("key") DO NOTHING;
INSERT INTO "RolePermission" ("id", "roleId", "permissionId", "isAllowed", "scope", "updatedAt")
SELECT 'office-oversight-hr-v1', r."id", p."id", true, 'ALL', CURRENT_TIMESTAMP
FROM "Role" r CROSS JOIN "Permission" p
WHERE r."key" = 'hr_manager' AND p."key" = 'correspondence.oversight.view'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
