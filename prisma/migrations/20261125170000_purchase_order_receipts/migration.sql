BEGIN;
ALTER TABLE "GoodsReceipt" ADD COLUMN "purchaseOrderRequestId" TEXT,
 ADD COLUMN "purchaseReceiptCreatedByUserId" TEXT;
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_purchaseOrderRequestId_fkey"
 FOREIGN KEY ("purchaseOrderRequestId") REFERENCES "WarehousePurchaseOrder"("requestId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_purchaseReceiptCreatedByUserId_fkey"
 FOREIGN KEY ("purchaseReceiptCreatedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "purchase_receipt_link_pair"
 CHECK (("purchaseOrderRequestId" IS NULL) = ("purchaseReceiptCreatedByUserId" IS NULL));
CREATE INDEX "GoodsReceipt_purchaseOrderRequestId_status_idx" ON "GoodsReceipt"("purchaseOrderRequestId", "status");
COMMIT;
