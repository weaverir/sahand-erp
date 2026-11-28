BEGIN;
CREATE TABLE "WarehousePackingMaterialPosting" (
 "id" TEXT PRIMARY KEY,
 "manifestId" TEXT NOT NULL REFERENCES "WarehousePackingManifest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "postedByUserId" TEXT NOT NULL,
 "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "mode" TEXT NOT NULL CHECK ("mode" IN ('CONSUME','NONE')),
 "note" TEXT NOT NULL CHECK (length(trim("note")) BETWEEN 3 AND 500),
 "evidence" JSONB NOT NULL
);
CREATE UNIQUE INDEX "WarehousePackingMaterialPosting_manifestId_key" ON "WarehousePackingMaterialPosting"("manifestId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT x.id,x.key,x.name,p."moduleId",'packing',x.action FROM "Permission" p CROSS JOIN (VALUES
 ('warehouse-packing-materials-33g2b2','warehouse.packing.materials','ثبت قطعی مصرف اقلام بسته‌بندی','materials'),
 ('warehouse-packing-reverse-33g2b2','warehouse.packing.reverse','برگشت کنترل‌شده بسته‌بندی','reverse')
) AS x(id,key,name,action) WHERE p."key"='warehouse.packing.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.packing.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='packing' AND (p."key",p."action") IN (('warehouse.packing.materials','materials'),('warehouse.packing.reverse','reverse')))<>2 THEN RAISE EXCEPTION 'Packing material permissions missing or inconsistent'; END IF;
END $$;
COMMIT;
