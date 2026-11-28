-- Additive; existing letters and their single-reviewer paths remain intact.
ALTER TYPE "CorrespondenceAction" ADD VALUE 'PARALLEL_REFERRED';
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REFERRAL_REPLIED';
CREATE TYPE "CorrespondenceReferralStatus" AS ENUM ('PENDING', 'REPLIED');
CREATE TABLE "CorrespondenceReferral" (
    "id" TEXT NOT NULL,
    "letterId" TEXT NOT NULL,
    "fromAssignmentId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "targetAssignmentId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "targetName" TEXT NOT NULL,
    "targetUnit" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "status" "CorrespondenceReferralStatus" NOT NULL DEFAULT 'PENDING',
    "response" TEXT,
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CorrespondenceReferral_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CorrespondenceReferral_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "CorrespondenceLetter"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CorrespondenceReferral_response_check" CHECK (("status" = 'PENDING' AND "response" IS NULL AND "repliedAt" IS NULL) OR ("status" = 'REPLIED' AND "response" IS NOT NULL AND "repliedAt" IS NOT NULL))
);
CREATE INDEX "CorrespondenceReferral_letterId_status_idx" ON "CorrespondenceReferral"("letterId", "status");
CREATE INDEX "CorrespondenceReferral_targetUserId_status_idx" ON "CorrespondenceReferral"("targetUserId", "status");
CREATE INDEX "CorrespondenceReferral_targetAssignmentId_status_idx" ON "CorrespondenceReferral"("targetAssignmentId", "status");
