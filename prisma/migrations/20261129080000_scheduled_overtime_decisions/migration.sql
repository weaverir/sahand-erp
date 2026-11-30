CREATE TABLE "ScheduledOvertimeDecision" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "periodId" TEXT NOT NULL REFERENCES "AttendanceMonthlyPeriod"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "employeeUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "workDate" DATE NOT NULL,
  "reviewerUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "evidenceKey" TEXT NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "periodRevision" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "compensatedMilliseconds" INTEGER NOT NULL,
  "candidateMilliseconds" INTEGER NOT NULL,
  "excludedMilliseconds" INTEGER NOT NULL,
  "approvedMinutes" INTEGER NOT NULL,
  "rejectedMilliseconds" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ScheduledOvertimeDecision_evidence_check" CHECK (
    "schemaVersion" = 1 AND "periodRevision" >= 1 AND
    "evidenceKey" ~ '^[a-f0-9]{64}$' AND "employeeUserId" <> "reviewerUserId" AND
    char_length(btrim("reason")) BETWEEN 5 AND 2000 AND
    "compensatedMilliseconds" >= 0 AND "excludedMilliseconds" >= 0 AND "candidateMilliseconds" > 0 AND
    "approvedMinutes" >= 0 AND "rejectedMilliseconds" >= 0 AND
    "approvedMinutes"::bigint * 60000 + "rejectedMilliseconds" = "candidateMilliseconds" AND
    (("status" = 'APPROVED' AND "approvedMinutes" > 0 AND "rejectedMilliseconds" = 0) OR
     ("status" = 'PARTIALLY_APPROVED' AND "approvedMinutes" > 0 AND "rejectedMilliseconds" > 0) OR
     ("status" = 'REJECTED' AND "approvedMinutes" = 0))
  )
);
CREATE UNIQUE INDEX "ScheduledOvertimeDecision_scope_key" ON "ScheduledOvertimeDecision"("periodId", "employeeUserId", "workDate");
CREATE UNIQUE INDEX "ScheduledOvertimeDecision_employee_date_key" ON "ScheduledOvertimeDecision"("employeeUserId", "workDate");
CREATE INDEX "ScheduledOvertimeDecision_reviewerUserId_idx" ON "ScheduledOvertimeDecision"("reviewerUserId");

-- Lock the authoritative period, not a client-supplied date range. Decisions
-- are immutable until an explicit reversal/reconciliation workflow exists.
CREATE FUNCTION sahand_guard_scheduled_overtime_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p RECORD; day_start TIMESTAMP;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'SCHEDULED_OVERTIME_DECISION_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  SELECT "status", "revision", "startsAt", "endsAt" INTO p FROM "AttendanceMonthlyPeriod"
    WHERE "id" = NEW."periodId" FOR UPDATE;
  day_start := NEW."workDate"::timestamp - interval '210 minutes';
  IF NOT FOUND OR p.status::text NOT IN ('OPEN','REOPENED','PENDING_REVIEW') OR p.revision <> NEW."periodRevision"
    OR day_start < p."startsAt" OR day_start + interval '1 day' > p."endsAt" THEN
    RAISE EXCEPTION 'SCHEDULED_OVERTIME_PERIOD_CONFLICT' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_scheduled_overtime_decision_guard BEFORE INSERT OR UPDATE OR DELETE ON "ScheduledOvertimeDecision"
FOR EACH ROW EXECUTE FUNCTION sahand_guard_scheduled_overtime_decision();

-- Prevent finalizing a period containing independent decisions until the
-- monthly engine can reconcile and persist them. Do not replace old guards.
CREATE FUNCTION sahand_guard_unintegrated_scheduled_overtime() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."status"::text IN ('PENDING_REVIEW','CLOSED') OR NEW."startsAt" <> OLD."startsAt" OR NEW."endsAt" <> OLD."endsAt")
     AND EXISTS (SELECT 1 FROM "ScheduledOvertimeDecision" WHERE "periodId" = OLD."id") THEN
    RAISE EXCEPTION 'SCHEDULED_OVERTIME_NOT_INTEGRATED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_scheduled_overtime_period_guard BEFORE UPDATE ON "AttendanceMonthlyPeriod"
FOR EACH ROW EXECUTE FUNCTION sahand_guard_unintegrated_scheduled_overtime();
