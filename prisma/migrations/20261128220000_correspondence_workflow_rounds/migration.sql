ALTER TABLE "CorrespondenceReferral" ADD COLUMN "workflowRound" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CorrespondenceReferral" ADD CONSTRAINT "CorrespondenceReferral_workflowRound_check" CHECK ("workflowRound" BETWEEN 0 AND 50);
CREATE INDEX "CorrespondenceReferral_letterId_workflowRound_idx" ON "CorrespondenceReferral"("letterId", "workflowRound");
