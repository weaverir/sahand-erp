-- Only receipt storage and independent opt-in grants. No operational table changes.
CREATE TABLE "NotificationReceipt" (
 "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "eventKey" TEXT NOT NULL,
 "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "NotificationReceipt_pkey" PRIMARY KEY ("userId", "eventKey"),
 CONSTRAINT "NotificationReceipt_key_check" CHECK ("eventKey" ~ '^[0-9a-f]{64}$')
);
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'notification-v1-' || m."key" || '-' || v.resource, m."key" || '.' || v.resource || '.receive', v.name, m."id", v.resource, 'receive'
FROM "Module" m JOIN (VALUES
 ('correspondence','notification','اعلان مکاتبات'),
 ('correspondence','task_notification','اعلان وظایف'),
 ('attendance','notification','اعلان مرخصی'),
 ('sales','notification','اعلان فروش'),
 ('production','notification','اعلان تولید'),
 ('warehouse','notification','اعلان انبار')
) AS v(module_key,resource,name) ON m."key"=v.module_key
ON CONFLICT ("key") DO NOTHING;
-- Copy explicit existing role grants (including deny) once, not implicit admin access.
INSERT INTO "RolePermission" ("id","roleId","permissionId","isAllowed","scope","updatedAt")
SELECT 'notification-v1-' || md5(rp."roleId" || ':' || dst."id"), rp."roleId", dst."id", rp."isAllowed", rp."scope", CURRENT_TIMESTAMP
FROM (VALUES
 ('correspondence.letter.view','correspondence.notification.receive'),
 ('correspondence.task.view','correspondence.task_notification.receive'),
 ('attendance.attendance.view','attendance.notification.receive'),
 ('sales.sales_order.view','sales.notification.receive'),
 ('production.sales_review.view','production.notification.receive'),
 ('warehouse.purchase_request.view','warehouse.notification.receive')
) AS v(source_key,dest_key)
JOIN "Permission" src ON src."key"=v.source_key
JOIN "Permission" dst ON dst."key"=v.dest_key
JOIN "RolePermission" rp ON rp."permissionId"=src."id"
JOIN "Role" r ON r."id"=rp."roleId" AND r."key"<>'system_admin'
ON CONFLICT ("roleId","permissionId") DO NOTHING;
