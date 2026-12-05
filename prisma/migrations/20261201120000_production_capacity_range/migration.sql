-- Additive. Old approved rates retain unknown bounds; do not invent history.
ALTER TABLE "ProductionOperationStandard"
  ADD COLUMN "minGoodPerHour" DECIMAL(18,4),
  ADD COLUMN "maxGoodPerHour" DECIMAL(18,4),
  ADD CONSTRAINT "production_standard_capacity_range_check" CHECK (
    ("minGoodPerHour" IS NULL AND "maxGoodPerHour" IS NULL)
    OR ("minGoodPerHour" IS NOT NULL AND "maxGoodPerHour" IS NOT NULL
      AND "minGoodPerHour" > 0 AND "minGoodPerHour" <= "goodPerHour"
      AND "goodPerHour" <= "maxGoodPerHour")
  );
