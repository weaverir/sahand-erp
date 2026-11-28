BEGIN;
CREATE TABLE "WarehousePackingConfirmation" (
 "id" TEXT PRIMARY KEY,
 "manifestId" TEXT NOT NULL REFERENCES "WarehousePackingManifest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "verifiedByUserId" TEXT NOT NULL,
 "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "note" TEXT NOT NULL,
 "evidence" JSONB NOT NULL,
 CHECK (length(trim("note")) BETWEEN 3 AND 500)
);
CREATE UNIQUE INDEX "WarehousePackingConfirmation_manifestId_key" ON "WarehousePackingConfirmation"("manifestId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT 'warehouse-packing-confirm-33g2b1','warehouse.packing.confirm','تأیید فیزیکی بسته‌های سفارش',p."moduleId",'packing','confirm' FROM "Permission" p WHERE p."key"='warehouse.packing.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.packing.view' AND v."moduleId"=p."moduleId" WHERE p."key"='warehouse.packing.confirm' AND p."resource"='packing' AND p."action"='confirm') THEN RAISE EXCEPTION 'Packing confirmation permission missing or inconsistent'; END IF;
END $$;
COMMIT;
