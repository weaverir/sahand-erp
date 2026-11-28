BEGIN;
CREATE TYPE "WarehousePurchaseOrderStatus" AS ENUM ('PENDING','APPROVED','REJECTED','CANCELLED');
CREATE TABLE "WarehousePurchaseOrder" (
 "requestId" TEXT PRIMARY KEY REFERENCES "WarehousePurchaseRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "quantity" DECIMAL(18,4) NOT NULL,
 "unit" "UnitOfMeasure" NOT NULL,
 "totalRial" DECIMAL(18,0) NOT NULL,
 "deliveryDate" TEXT NOT NULL,
 "note" TEXT NOT NULL,
 "status" "WarehousePurchaseOrderStatus" NOT NULL DEFAULT 'PENDING',
 "revision" INTEGER NOT NULL DEFAULT 1,
 "createdByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "decidedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "decisionNote" TEXT,
 "decidedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "purchase_order_amounts" CHECK ("totalRial">0 AND "quantity">0 AND ("unit" NOT IN ('PIECE','BOX','ROLL','SET') OR "quantity"=trunc("quantity"))),
 CONSTRAINT "purchase_order_delivery" CHECK ("deliveryDate" ~ '^20[2-9][0-9]-[0-9]{2}-[0-9]{2}$'),
 CONSTRAINT "purchase_order_note" CHECK (char_length(btrim("note")) BETWEEN 3 AND 1000),
 CONSTRAINT "purchase_order_state" CHECK (("status"='PENDING' AND "revision"=1 AND "decidedByUserId" IS NULL AND "decidedAt" IS NULL AND "decisionNote" IS NULL) OR ("status"<>'PENDING' AND "revision"=2 AND "decidedByUserId" IS NOT NULL AND "decidedAt" IS NOT NULL AND "decidedAt">="createdAt" AND "decisionNote" IS NOT NULL AND char_length(btrim("decisionNote")) BETWEEN 3 AND 1000 AND (("status"='CANCELLED' AND "decidedByUserId"="createdByUserId") OR ("status" IN ('APPROVED','REJECTED') AND "decidedByUserId"<>"createdByUserId"))))
);
CREATE INDEX "WarehousePurchaseOrder_status_createdAt_idx" ON "WarehousePurchaseOrder"("status","createdAt");
CREATE INDEX "WarehousePurchaseOrder_createdByUserId_idx" ON "WarehousePurchaseOrder"("createdByUserId");
INSERT INTO "Permission" ("id","key","name","moduleId","resource","action") SELECT p.id,p.key,p.name,v."moduleId",'purchase_order',p.action FROM "Permission" v CROSS JOIN (VALUES
 ('warehouse-order-view-30b','warehouse.purchase_order.view','مشاهده سفارش خرید','view'),
 ('warehouse-order-create-30b','warehouse.purchase_order.create','ثبت و لغو پیش‌نویس سفارش خرید','create'),
 ('warehouse-order-approve-30b','warehouse.purchase_order.approve','تأیید مستقل سفارش خرید','approve')
) AS p(id,key,name,action) WHERE v."key"='warehouse.stock.view' ON CONFLICT ("key") DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM "Permission" p JOIN "Permission" v ON v."key"='warehouse.stock.view' AND v."moduleId"=p."moduleId" WHERE p."resource"='purchase_order' AND (p."key",p."action") IN (('warehouse.purchase_order.view','view'),('warehouse.purchase_order.create','create'),('warehouse.purchase_order.approve','approve')))<>3 THEN RAISE EXCEPTION 'Purchase order permission catalog missing or inconsistent'; END IF;
END $$;
COMMIT;
