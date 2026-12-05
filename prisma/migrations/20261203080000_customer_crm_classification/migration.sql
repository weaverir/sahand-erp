BEGIN;

CREATE TYPE "CustomerType" AS ENUM ('UNSPECIFIED', 'INDIVIDUAL', 'COMPANY');

CREATE TABLE "CustomerCrmCategory" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "description" TEXT,
  "colorKey" TEXT NOT NULL DEFAULT 'slate',
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCrmCategory_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCrmCategory_colorKey_check" CHECK ("colorKey" IN ('slate', 'blue', 'violet', 'emerald', 'amber', 'rose'))
);
CREATE UNIQUE INDEX "CustomerCrmCategory_normalizedName_key" ON "CustomerCrmCategory"("normalizedName");
CREATE INDEX "CustomerCrmCategory_isActive_name_idx" ON "CustomerCrmCategory"("isActive", "name");

CREATE TABLE "CustomerCrmTag" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "normalizedName" TEXT NOT NULL,
  "description" TEXT,
  "colorKey" TEXT NOT NULL DEFAULT 'slate',
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCrmTag_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCrmTag_colorKey_check" CHECK ("colorKey" IN ('slate', 'blue', 'violet', 'emerald', 'amber', 'rose'))
);
CREATE UNIQUE INDEX "CustomerCrmTag_normalizedName_key" ON "CustomerCrmTag"("normalizedName");
CREATE INDEX "CustomerCrmTag_isActive_name_idx" ON "CustomerCrmTag"("isActive", "name");

CREATE TABLE "CustomerCrmClassification" (
  "customerId" TEXT NOT NULL,
  "customerType" "CustomerType" NOT NULL DEFAULT 'UNSPECIFIED',
  "categoryId" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCrmClassification_pkey" PRIMARY KEY ("customerId"),
  CONSTRAINT "CustomerCrmClassification_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "CustomerCrmClassification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmClassification_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "CustomerCrmCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "CustomerCrmClassification_categoryId_idx" ON "CustomerCrmClassification"("categoryId");
CREATE INDEX "CustomerCrmClassification_customerType_idx" ON "CustomerCrmClassification"("customerType");

CREATE TABLE "CustomerCrmTagAssignment" (
  "customerId" TEXT NOT NULL,
  "tagId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCrmTagAssignment_pkey" PRIMARY KEY ("customerId", "tagId"),
  CONSTRAINT "CustomerCrmTagAssignment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerCrmClassification"("customerId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmTagAssignment_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "CustomerCrmTag"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CustomerCrmTagAssignment_tagId_idx" ON "CustomerCrmTagAssignment"("tagId");

-- Register only. No ordinary role receives either permission automatically.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'crm-customer-classify-v1', 'sales.customer.classify', 'دسته‌بندی و برچسب‌گذاری مشتریان', m."id", 'customer', 'classify'
FROM "Module" m WHERE m."key" = 'sales'
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'crm-customer-classification-manage-v1', 'sales.customer.classification.manage', 'مدیریت دسته‌بندی‌ها و برچسب‌های مشتریان', m."id", 'customer', 'classification_manage'
FROM "Module" m WHERE m."key" = 'sales'
ON CONFLICT ("key") DO NOTHING;

COMMIT;
