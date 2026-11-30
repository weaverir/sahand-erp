-- Additive: old letters keep their original workflow (returnMode NULL).
CREATE TYPE "CorrespondenceReturnMode" AS ENUM ('DIRECT', 'CHAIN', 'SELECTIVE');
ALTER TYPE "CorrespondenceAction" ADD VALUE IF NOT EXISTS 'RETURNED';
ALTER TABLE "CorrespondenceLetter"
 ADD COLUMN "returnMode" "CorrespondenceReturnMode",
 ADD COLUMN "routeStack" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
 ADD COLUMN "returnStarted" BOOLEAN NOT NULL DEFAULT false,
 ADD COLUMN "responseDeliveredAt" TIMESTAMP(3);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-return-v1-' || v.resource || '-' || v.action, CASE WHEN v.resource = 'letter' THEN 'correspondence.close' ELSE 'correspondence.' || v.resource || '.' || v.action END, v.name, m."id", v.resource, v.action
FROM "Module" m CROSS JOIN (VALUES
 ('return','direct','پاسخ مستقیم به فرستنده'),
 ('return','chain','بازگشت زنجیره‌ای پاسخ'),
 ('return','selective','بازگشت انتخابی پاسخ'),
 ('letter','close','مختومه کردن پس از پاسخ')
) AS v(resource, action, name) WHERE m."key" = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
