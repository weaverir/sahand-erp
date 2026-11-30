-- Keep approved evidence intact; cancellation is a separate terminal decision.
ALTER TABLE "ExceptionalShift" ADD COLUMN "cancelledAt" TIMESTAMP(3),
 ADD COLUMN "cancelledByUserId" TEXT, ADD COLUMN "cancellationReason" TEXT,
 ADD COLUMN "replacesShiftId" TEXT;
ALTER TABLE "ExceptionalShift" ADD CONSTRAINT "ExceptionalShift_cancelledByUserId_fkey" FOREIGN KEY ("cancelledByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ExceptionalShift" ADD CONSTRAINT "ExceptionalShift_replacesShiftId_fkey" FOREIGN KEY ("replacesShiftId") REFERENCES "ExceptionalShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ExceptionalShift_replacesShiftId_key" ON "ExceptionalShift"("replacesShiftId");
ALTER TABLE "ExceptionalShift" DROP CONSTRAINT "ExceptionalShift_review_check",
 ADD CONSTRAINT "ExceptionalShift_review_check" CHECK (
 (("status" = 'PENDING' AND "reviewedByUserId" IS NULL AND "reviewedAt" IS NULL AND "reviewReason" IS NULL AND "version" = 1)
 OR ("status" IN ('APPROVED','REJECTED') AND "reviewedByUserId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL AND "version" = 2))
 AND "cancelledAt" IS NULL AND "cancelledByUserId" IS NULL AND "cancellationReason" IS NULL
 OR ("status" = 'CANCELLED' AND "version" = 3 AND "reviewedByUserId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL
 AND "cancelledAt" IS NOT NULL AND "cancelledByUserId" IS NOT NULL AND "cancellationReason" IS NOT NULL
 AND "cancelledAt" >= "reviewedAt" AND "cancelledAt" < "workDate"::timestamp - interval '3 hours 30 minutes'
 AND length(btrim("cancellationReason")) >= 5));
ALTER TABLE "ExceptionalShift" ADD CONSTRAINT "ExceptionalShift_replacement_check" CHECK ("replacesShiftId" IS NULL OR ("replacesShiftId" <> "id" AND "status" IN ('APPROVED','CANCELLED')));
-- Existing partial unique active-date index and monthly lock trigger are retained.
