-- The parallel-workflow enum migration added REJECTED and CANCELLED, but the
-- existing response CHECK still accepted only the original three statuses.
-- Preserve every previous valid row; allow the new terminal states only for
-- root REVIEW/APPROVAL branches with the response shape used by the workflow.
-- A single ALTER TABLE is atomic; validation is not disabled.
ALTER TABLE "CorrespondenceReferral"
    DROP CONSTRAINT "CorrespondenceReferral_response_check",
    ADD CONSTRAINT "CorrespondenceReferral_response_check" CHECK (
        ("kind" = 'INFORMATION' AND "status" = 'INFORMATIONAL' AND "dueAt" IS NULL AND "response" IS NULL AND "repliedAt" IS NULL AND "interimResponse" IS NULL AND "interimRepliedAt" IS NULL)
        OR ("kind" <> 'INFORMATION' AND (("status" = 'PENDING' AND "response" IS NULL AND "repliedAt" IS NULL) OR ("status" = 'REPLIED' AND "response" IS NOT NULL AND "repliedAt" IS NOT NULL)) AND (("interimResponse" IS NULL AND "interimRepliedAt" IS NULL) OR ("interimResponse" IS NOT NULL AND "interimRepliedAt" IS NOT NULL)))
        OR ("kind" IN ('REVIEW', 'APPROVAL') AND "parentReferralId" IS NULL AND "interimResponse" IS NULL AND "interimRepliedAt" IS NULL AND (
            ("status" = 'REJECTED' AND "response" IS NOT NULL AND length(btrim("response")) > 0 AND "repliedAt" IS NOT NULL)
            OR ("status" = 'CANCELLED' AND "response" IS NULL AND "repliedAt" IS NULL)
        ))
    );
