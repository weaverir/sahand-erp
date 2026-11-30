BEGIN;
CREATE TABLE "SpecialOvertimeDecision" (
  "id" TEXT PRIMARY KEY,
  "periodId" TEXT NOT NULL REFERENCES "AttendanceMonthlyPeriod"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "employeeUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "recordId" TEXT NOT NULL REFERENCES "AttendanceRecord"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "workDate" DATE NOT NULL,
  "civilDate" DATE NOT NULL,
  "reviewerUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "periodRevision" INTEGER NOT NULL,
  "evidenceKey" TEXT NOT NULL,
  "dayKind" TEXT NOT NULL,
  "selectedIntervals" JSONB NOT NULL,
  "candidateMilliseconds" INTEGER NOT NULL,
  "selectedMilliseconds" INTEGER NOT NULL,
  "selectedNetMilliseconds" INTEGER NOT NULL,
  "selectedNightNetMilliseconds" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "decidedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SpecialOvertimeDecision_evidence_check" CHECK (
    "employeeUserId" <> "reviewerUserId" AND "periodRevision" >= 1 AND
    "evidenceKey" ~ '^[a-f0-9]{64}$' AND "dayKind" IN ('FRIDAY','OFFICIAL_HOLIDAY','REST_DAY') AND
    char_length(btrim("reason")) BETWEEN 5 AND 2000 AND
    "candidateMilliseconds" > 0 AND "selectedMilliseconds" BETWEEN 0 AND "candidateMilliseconds" AND
    "selectedNetMilliseconds" BETWEEN 0 AND "selectedMilliseconds" AND
    "selectedNightNetMilliseconds" BETWEEN 0 AND "selectedNetMilliseconds" AND
    jsonb_typeof("selectedIntervals") = 'array' AND
    CASE WHEN jsonb_typeof("selectedIntervals") = 'array' THEN
      jsonb_array_length("selectedIntervals") <= 100 AND ((jsonb_array_length("selectedIntervals") = 0) = ("selectedMilliseconds" = 0))
    ELSE false END
  )
);
CREATE UNIQUE INDEX "SpecialOvertimeDecision_revision_key" ON "SpecialOvertimeDecision"("recordId","civilDate","periodRevision");
CREATE INDEX "SpecialOvertimeDecision_scope_idx" ON "SpecialOvertimeDecision"("periodId","employeeUserId","recordId","civilDate");
CREATE INDEX "SpecialOvertimeDecision_reviewerUserId_idx" ON "SpecialOvertimeDecision"("reviewerUserId");
CREATE FUNCTION sahand_guard_special_overtime_decision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p RECORD; origin_start TIMESTAMP; civil_start TIMESTAMP; owner_id TEXT; origin_date DATE; prior RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_IMMUTABLE' USING ERRCODE='23514'; END IF;
  SELECT a."userId", r."workDate" INTO owner_id,origin_date FROM public."AttendanceRecord" r JOIN public."EmployeeAssignment" a ON a."id"=r."employeeAssignmentId" WHERE r."id"=NEW."recordId" FOR UPDATE OF r;
  IF NOT FOUND OR owner_id IS DISTINCT FROM NEW."employeeUserId" OR origin_date IS DISTINCT FROM NEW."workDate" THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_RECORD_CONFLICT' USING ERRCODE='23514'; END IF;
  SELECT "status","revision","startsAt","endsAt" INTO p FROM public."AttendanceMonthlyPeriod" WHERE "id"=NEW."periodId" FOR UPDATE;
  origin_start := (NEW."workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
  civil_start := (NEW."civilDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
  IF NOT FOUND OR p.status::text NOT IN ('OPEN','REOPENED','PENDING_REVIEW') OR p.revision <> NEW."periodRevision" OR origin_start < p."startsAt" OR origin_start+interval '1 day' > p."endsAt" OR civil_start < p."startsAt" OR civil_start+interval '1 day' > p."endsAt" THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_PERIOD_CONFLICT' USING ERRCODE='23514'; END IF;
  SELECT "periodId","evidenceKey","periodRevision" INTO prior FROM public."SpecialOvertimeDecision" WHERE "recordId"=NEW."recordId" AND "civilDate"=NEW."civilDate" ORDER BY "periodRevision" DESC LIMIT 1;
  IF FOUND AND (prior."periodId" <> NEW."periodId" OR prior."evidenceKey" = NEW."evidenceKey" OR prior."periodRevision" >= NEW."periodRevision") THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_DUPLICATE_OR_SCOPE' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_special_overtime_decision_guard BEFORE INSERT OR UPDATE OR DELETE ON "SpecialOvertimeDecision" FOR EACH ROW EXECUTE FUNCTION sahand_guard_special_overtime_decision();
-- Decisions remain independent until final payroll integration. Never weaken the existing guard.
CREATE FUNCTION sahand_guard_unintegrated_special_overtime() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF (NEW."status"::text IN ('PENDING_REVIEW','CLOSED') OR NEW."startsAt" <> OLD."startsAt" OR NEW."endsAt" <> OLD."endsAt") AND EXISTS (SELECT 1 FROM public."SpecialOvertimeDecision" WHERE "periodId"=OLD."id") THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_NOT_INTEGRATED' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_special_overtime_period_guard BEFORE UPDATE ON "AttendanceMonthlyPeriod" FOR EACH ROW EXECUTE FUNCTION sahand_guard_unintegrated_special_overtime();
COMMIT;
