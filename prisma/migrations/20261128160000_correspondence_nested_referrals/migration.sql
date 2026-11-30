-- Preserve all existing referrals as roots; optional parent link for new delegations.
ALTER TABLE "CorrespondenceReferral" ADD COLUMN "parentReferralId" TEXT;
ALTER TABLE "CorrespondenceReferral" ADD CONSTRAINT "CorrespondenceReferral_parentReferralId_fkey" FOREIGN KEY ("parentReferralId") REFERENCES "CorrespondenceReferral"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CorrespondenceReferral" ADD CONSTRAINT "CorrespondenceReferral_parent_not_self" CHECK ("parentReferralId" IS NULL OR "parentReferralId" <> "id");
CREATE INDEX "CorrespondenceReferral_parentReferralId_status_idx" ON "CorrespondenceReferral"("parentReferralId", "status");
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-referral-delegate-v1', 'correspondence.referral.delegate', 'ایجاد پاراف زیرمجموعه', "id", 'referral', 'delegate'
FROM "Module" WHERE "key" = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
