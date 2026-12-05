BEGIN;
CREATE TYPE "CommercialPartyKind" AS ENUM ('INDIVIDUAL', 'COMPANY');
ALTER TABLE "Customer" ADD COLUMN "partyKind" "CommercialPartyKind", ADD COLUMN "economicCode" TEXT, ADD COLUMN "registrationNumber" TEXT;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_commercial_registration_check" CHECK ("partyKind" IS DISTINCT FROM 'INDIVIDUAL' OR "registrationNumber" IS NULL);
CREATE TABLE "AccountingCompanyProfile" (
  "id" TEXT PRIMARY KEY CHECK ("id" = 'PRIMARY'),
  "nationalId" TEXT NOT NULL CHECK ("nationalId" ~ '^[0-9]{11}$'),
  "economicCode" TEXT NOT NULL CHECK ("economicCode" ~ '^[0-9]{1,40}$'),
  "registrationNumber" TEXT NOT NULL CHECK ("registrationNumber" ~ '^[0-9]{1,40}$'),
  "phone" TEXT,
  "address" TEXT,
  "postalCode" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
  "updatedAt" TIMESTAMP(3) NOT NULL
);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'accounting_company_profile_' || v.action || '_20261205', 'accounting.company_profile.' || v.action, v.name, m."id", 'company_profile', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('view','مشاهده مشخصات حقوقی فروشنده'),('update','ثبت و ویرایش مشخصات حقوقی فروشنده')) AS v(action,name)
JOIN "Module" m ON m."key"='accounting' ON CONFLICT DO NOTHING;
COMMIT;
