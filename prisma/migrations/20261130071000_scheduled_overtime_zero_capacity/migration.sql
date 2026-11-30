BEGIN;
-- Preserve historical immutable rows; zero-capacity rejection must supersede a prior decision.
ALTER TABLE "ScheduledOvertimeDecision" DROP CONSTRAINT "ScheduledOvertimeDecision_evidence_check";
ALTER TABLE "ScheduledOvertimeDecision" ADD CONSTRAINT "ScheduledOvertimeDecision_evidence_check" CHECK (
    "schemaVersion" = 1 AND "periodRevision" >= 1 AND
    "evidenceKey" ~ '^[a-f0-9]{64}$' AND "employeeUserId" <> "reviewerUserId" AND
    char_length(btrim("reason")) BETWEEN 5 AND 2000 AND
    "compensatedMilliseconds" >= 0 AND "excludedMilliseconds" >= 0 AND ("candidateMilliseconds" > 0 OR ("candidateMilliseconds" = 0 AND "previousDecisionId" IS NOT NULL AND "status" = 'REJECTED')) AND
    "approvedMinutes" >= 0 AND "rejectedMilliseconds" >= 0 AND
    "approvedMinutes"::bigint * 60000 + "rejectedMilliseconds" = "candidateMilliseconds" AND
    (("status" = 'APPROVED' AND "approvedMinutes" > 0 AND "rejectedMilliseconds" = 0) OR
     ("status" = 'PARTIALLY_APPROVED' AND "approvedMinutes" > 0 AND "rejectedMilliseconds" > 0) OR
     ("status" = 'REJECTED' AND "approvedMinutes" = 0))
  );
COMMIT;
