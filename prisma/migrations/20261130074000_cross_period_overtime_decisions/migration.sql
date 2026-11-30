BEGIN;
ALTER TABLE "SpecialOvertimeDecision" DROP CONSTRAINT "SpecialOvertimeDecision_evidence_check";
ALTER TABLE "SpecialOvertimeDecision" ADD CONSTRAINT "SpecialOvertimeDecision_evidence_check" CHECK (
    "employeeUserId" <> "reviewerUserId" AND "periodRevision" >= 1 AND
    "evidenceKey" ~ '^[a-f0-9]{64}$' AND "dayKind" IN ('FRIDAY','OFFICIAL_HOLIDAY','REST_DAY','REGULAR') AND
    char_length(btrim("reason")) BETWEEN 5 AND 2000 AND
    "candidateMilliseconds" >= 0 AND "selectedMilliseconds" BETWEEN 0 AND "candidateMilliseconds" AND
    "selectedNetMilliseconds" BETWEEN 0 AND "selectedMilliseconds" AND
    "selectedNightNetMilliseconds" BETWEEN 0 AND "selectedNetMilliseconds" AND
    jsonb_typeof("selectedIntervals") = 'array' AND
    CASE WHEN jsonb_typeof("selectedIntervals") = 'array' THEN
      jsonb_array_length("selectedIntervals") <= 100 AND ((jsonb_array_length("selectedIntervals") = 0) = ("selectedMilliseconds" = 0))
    ELSE false END
  );
CREATE OR REPLACE FUNCTION public.sahand_guard_special_overtime_decision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p RECORD; source_period RECORD; target_start TIMESTAMP; carry BOOLEAN; origin_start TIMESTAMP; civil_start TIMESTAMP; owner_id TEXT; origin_date DATE; prior RECORD;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_IMMUTABLE' USING ERRCODE='23514'; END IF;
  SELECT a."userId", r."workDate" INTO owner_id,origin_date FROM public."AttendanceRecord" r JOIN public."EmployeeAssignment" a ON a."id"=r."employeeAssignmentId" WHERE r."id"=NEW."recordId" FOR UPDATE OF r;
  IF NOT FOUND OR owner_id IS DISTINCT FROM NEW."employeeUserId" OR origin_date IS DISTINCT FROM NEW."workDate" THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_RECORD_CONFLICT' USING ERRCODE='23514'; END IF;
  origin_start := (NEW."workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
  civil_start := (NEW."civilDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
  SELECT "startsAt" INTO target_start FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."periodId";
  IF NOT FOUND THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_PERIOD_CONFLICT' USING ERRCODE='23514'; END IF;
  carry := origin_start < target_start;
  -- Both rows locked in the same deterministic order as the API.
  PERFORM id FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."periodId" OR (carry AND "endsAt"=target_start AND "startsAt"<=origin_start) ORDER BY "startsAt",id FOR UPDATE;
  SELECT "status","revision","startsAt","endsAt" INTO p FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."periodId";
  IF NOT FOUND OR p."startsAt"<>target_start OR p.status::text NOT IN ('OPEN','REOPENED','PENDING_REVIEW') OR p.revision<>NEW."periodRevision" OR civil_start<p."startsAt" OR civil_start+interval '1 day'>p."endsAt" THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_PERIOD_CONFLICT' USING ERRCODE='23514'; END IF;
  IF carry THEN
    IF (SELECT count(*) FROM public."AttendanceMonthlyPeriod" WHERE "endsAt"=p."startsAt" AND "startsAt"<=origin_start)<>1 THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_ORIGIN_CONFLICT' USING ERRCODE='23514'; END IF;
    SELECT id,status INTO source_period FROM public."AttendanceMonthlyPeriod" WHERE "endsAt"=p."startsAt" AND "startsAt"<=origin_start;
    IF source_period.status::text NOT IN ('OPEN','REOPENED','PENDING_REVIEW') OR origin_start+interval '1 day'>p."startsAt" THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_ORIGIN_CONFLICT' USING ERRCODE='23514'; END IF;
  ELSIF origin_start+interval '1 day'>p."endsAt" OR NEW."dayKind"='REGULAR' THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_PERIOD_CONFLICT' USING ERRCODE='23514'; END IF;
  SELECT "periodId","evidenceKey","periodRevision" INTO prior FROM public."SpecialOvertimeDecision" WHERE "recordId"=NEW."recordId" AND "civilDate"=NEW."civilDate" ORDER BY "periodRevision" DESC LIMIT 1;
  IF FOUND AND (prior."periodId" <> NEW."periodId" OR prior."evidenceKey" = NEW."evidenceKey" OR prior."periodRevision" >= NEW."periodRevision") THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_DUPLICATE_OR_SCOPE' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.sahand_guard_unintegrated_special_overtime() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF (NEW."status"::text IN ('PENDING_REVIEW','CLOSED') OR NEW."startsAt" <> OLD."startsAt" OR NEW."endsAt" <> OLD."endsAt") AND EXISTS (SELECT 1 FROM public."SpecialOvertimeDecision" WHERE "periodId"=OLD."id" OR ("periodId"<>OLD."id" AND (("workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')>=OLD."startsAt" AND (("workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')<OLD."endsAt")) THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_NOT_INTEGRATED' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
-- The origin is a civil scope rather than a foreign key on the decision;
-- prevent deleting it while an immutable receiving-period decision refers to it.
CREATE FUNCTION public.sahand_guard_cross_period_origin_delete() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public."SpecialOvertimeDecision" WHERE "periodId"<>OLD."id" AND (("workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')>=OLD."startsAt" AND (("workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')<OLD."endsAt") THEN RAISE EXCEPTION 'SPECIAL_OVERTIME_ORIGIN_IN_USE' USING ERRCODE='23514'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER sahand_cross_period_origin_delete_guard BEFORE DELETE ON "AttendanceMonthlyPeriod" FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_cross_period_origin_delete();
COMMIT;
