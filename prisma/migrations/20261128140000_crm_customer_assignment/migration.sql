BEGIN;
CREATE TABLE "CustomerCrmAssignment" (
  "customerId" TEXT NOT NULL,
  "ownerUserId" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCrmAssignment_pkey" PRIMARY KEY ("customerId"),
  CONSTRAINT "CustomerCrmAssignment_revision_check" CHECK ("revision" > 0),
  CONSTRAINT "CustomerCrmAssignment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmAssignment_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CustomerCrmAssignment_ownerUserId_idx" ON "CustomerCrmAssignment"("ownerUserId");
CREATE TABLE "CustomerCrmShare" (
  "customerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCrmShare_pkey" PRIMARY KEY ("customerId", "userId"),
  CONSTRAINT "CustomerCrmShare_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "CustomerCrmAssignment"("customerId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerCrmShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CustomerCrmShare_userId_idx" ON "CustomerCrmShare"("userId");
-- Register only; do not automatically grant the permission to any role.
-- On a fresh database the seed registers this if the module does not yet exist.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'crm-customer-assign-v1', 'sales.customer.assign', 'تخصیص و اشتراک مشتریان', m."id", 'customer', 'assign'
FROM "Module" m WHERE m."key" = 'sales'
ON CONFLICT ("key") DO NOTHING;
COMMIT;
