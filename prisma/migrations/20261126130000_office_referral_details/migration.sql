-- Add typed referrals; legacy referrals retain their existing required-response semantics.
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REFERRAL_INTERIM_REPLIED';
ALTER TYPE "CorrespondenceReferralStatus" ADD VALUE 'INFORMATIONAL';
CREATE TYPE "CorrespondenceReferralKind" AS ENUM ('ACTION', 'INFORMATION', 'REVIEW', 'APPROVAL', 'FOLLOW_UP');
ALTER TABLE "CorrespondenceReferral"
    ADD COLUMN "kind" "CorrespondenceReferralKind" NOT NULL DEFAULT 'ACTION',
    ADD COLUMN "priority" "CorrespondencePriority" NOT NULL DEFAULT 'NORMAL',
    ADD COLUMN "interimResponse" TEXT,
    ADD COLUMN "interimRepliedAt" TIMESTAMP(3);
-- Compare the newly added enum through text, avoiding a reference to an uncommitted enum value.
ALTER TABLE "CorrespondenceReferral" DROP CONSTRAINT "CorrespondenceReferral_response_check";
ALTER TABLE "CorrespondenceReferral" ADD CONSTRAINT "CorrespondenceReferral_response_check" CHECK (
    ("kind" = 'INFORMATION' AND "status"::text = 'INFORMATIONAL' AND "dueAt" IS NULL AND "response" IS NULL AND "repliedAt" IS NULL AND "interimResponse" IS NULL AND "interimRepliedAt" IS NULL)
    OR ("kind" <> 'INFORMATION' AND (("status" = 'PENDING' AND "response" IS NULL AND "repliedAt" IS NULL) OR ("status" = 'REPLIED' AND "response" IS NOT NULL AND "repliedAt" IS NOT NULL)) AND (("interimResponse" IS NULL AND "interimRepliedAt" IS NULL) OR ("interimResponse" IS NOT NULL AND "interimRepliedAt" IS NOT NULL)))
);
CREATE INDEX "CorrespondenceReferral_status_dueAt_idx" ON "CorrespondenceReferral"("status", "dueAt");
