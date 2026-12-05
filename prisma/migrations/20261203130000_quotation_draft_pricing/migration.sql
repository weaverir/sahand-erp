-- Additive; historical quotations remain unchanged and are not given inferred tax values.
ALTER TABLE "Quotation" ADD COLUMN "vatRatePercent" INTEGER,
  ADD COLUMN "pricingSnapshot" JSONB;
ALTER TABLE "QuotationLine" ADD COLUMN "discountAmount" DECIMAL(18,4);
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_pricing_snapshot_consistency" CHECK (
  ("vatRatePercent" IS NULL AND "pricingSnapshot" IS NULL) OR
  ("vatRatePercent" IS NOT NULL AND "vatRatePercent" IN (0,10) AND "pricingSnapshot" IS NOT NULL AND jsonb_typeof("pricingSnapshot") = 'object')
);
ALTER TABLE "QuotationLine" ADD CONSTRAINT "QuotationLine_fixed_discount_consistency" CHECK (
  "discountAmount" IS NULL OR ("discountAmount" >= 0 AND "discountPercent" = 0 AND "discountAmount" = trunc("discountAmount"))
);
