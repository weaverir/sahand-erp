-- Additive: legacy routing versions and existing work orders remain untouched.
ALTER TABLE "RoutingVersion" ADD COLUMN "createdByUserId" TEXT;
ALTER TABLE "RoutingVersion" ADD COLUMN "approvedByUserId" TEXT;
ALTER TABLE "RoutingVersion" ADD COLUMN "approvedAt" TIMESTAMP(3);
ALTER TABLE "RoutingStep" ADD COLUMN "inputUnit" "UnitOfMeasure";
ALTER TABLE "RoutingStep" ADD COLUMN "outputUnit" "UnitOfMeasure";
ALTER TABLE "RoutingStep" ADD COLUMN "incomingMultiplier" DECIMAL(18,4);
ALTER TABLE "RoutingStep" ADD CONSTRAINT "RoutingStep_incomingMultiplier_positive" CHECK ("incomingMultiplier" IS NULL OR "incomingMultiplier" > 0);
