BEGIN;
CREATE TYPE "WarehousePurchaseRequestStatus" AS ENUM ('PENDING','APPROVED','REJECTED','CANCELLED');
CREATE TABLE "WarehousePurchaseRequest" (
  "id" TEXT PRIMARY KEY,
  "itemId" TEXT NOT NULL REFERENCES "Item"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "itemSku" TEXT NOT NULL,
  "supplierCode" TEXT NOT NULL,
  "unit" "UnitOfMeasure" NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "note" TEXT NOT NULL,
  "status" "WarehousePurchaseRequestStatus" NOT NULL DEFAULT 'PENDING',
  "revision" INTEGER NOT NULL DEFAULT 1,
  "requestedByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "decidedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "decisionNote" TEXT,
  "decidedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_request_quantity" CHECK ("quantity">0 AND ("unit" NOT IN ('PIECE','BOX','ROLL','SET') OR "quantity"=trunc("quantity"))),
  CONSTRAINT "purchase_request_note" CHECK (char_length(btrim("note")) BETWEEN 3 AND 1000),
  CONSTRAINT "purchase_request_state" CHECK (("status"='PENDING' AND "revision"=1 AND "decidedByUserId" IS NULL AND "decisionNote" IS NULL AND "decidedAt" IS NULL) OR ("status"<>'PENDING' AND "revision"=2 AND "decidedByUserId" IS NOT NULL AND "decisionNote" IS NOT NULL AND char_length(btrim("decisionNote")) BETWEEN 3 AND 1000 AND "decidedAt" IS NOT NULL AND "decidedAt">="createdAt" AND (("status"='CANCELLED' AND "decidedByUserId"="requestedByUserId") OR ("status" IN ('APPROVED','REJECTED') AND "decidedByUserId"<>"requestedByUserId"))))
);
CREATE INDEX "WarehousePurchaseRequest_status_createdAt_idx" ON "WarehousePurchaseRequest"("status","createdAt");
CREATE INDEX "WarehousePurchaseRequest_itemId_idx" ON "WarehousePurchaseRequest"("itemId");
CREATE INDEX "WarehousePurchaseRequest_supplierId_idx" ON "WarehousePurchaseRequest"("supplierId");
CREATE INDEX "WarehousePurchaseRequest_requestedByUserId_idx" ON "WarehousePurchaseRequest"("requestedByUserId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action")
SELECT p.id,p.key,p.name,v."moduleId",'purchase_request',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('warehouse-purchase-view-30','warehouse.purchase_request.view','مشاهده درخواست خرید','view'),
 ('warehouse-purchase-create-30','warehouse.purchase_request.create','ثبت و لغو درخواست خرید','create'),
 ('warehouse-purchase-approve-30','warehouse.purchase_request.approve','تأیید مستقل درخواست خرید','approve')
) AS p(id,key,name,action) WHERE v."key"='warehouse.stock.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.stock.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='purchase_request' AND (p."key",p."action") IN (('warehouse.purchase_request.view','view'),('warehouse.purchase_request.create','create'),('warehouse.purchase_request.approve','approve')))<>3 THEN RAISE EXCEPTION 'Purchase permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
