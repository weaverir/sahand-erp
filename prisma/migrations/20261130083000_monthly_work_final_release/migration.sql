BEGIN;
-- Append-only final worktime handoff. This deliberately does not change the
-- CLOSED guards, legacy summary, payroll entitlement or existing audit rows.
CREATE UNIQUE INDEX "AuditLog_monthly_final_release_sequence_key" ON public."AuditLog" ("entityId", (("details"->>'sequence')::integer)) WHERE "action"='MONTHLY_WORK_FINAL_RELEASE_V1';
CREATE FUNCTION public.sahand_guard_final_worktime_release() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE p record; previous record; b jsonb; entries jsonb; seq integer; n integer; matched integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    IF OLD."action"='MONTHLY_WORK_FINAL_RELEASE_V1' THEN
      RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF NEW."action"='MONTHLY_WORK_FINAL_RELEASE_V1' THEN
      RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."action"<>'MONTHLY_WORK_FINAL_RELEASE_V1' THEN RETURN NEW; END IF;
  b:=NEW."details"->'basis'; entries:=b->'entries';
  IF (NEW."entityType"='AttendanceMonthlyPeriod' AND NEW."entityId" IS NOT NULL AND NEW."actorUserId" IS NOT NULL
      AND jsonb_typeof(NEW."details")='object' AND jsonb_typeof(b)='object' AND jsonb_typeof(entries)='array'
      AND NEW."details"->>'worktimeFinalized'='true' AND NEW."details"->>'sourceLocked'='false' AND NEW."details"->>'payrollIntegrated'='false'
      AND NEW."details"->>'evidenceKey' ~ '^[a-f0-9]{64}$' AND NEW."details"->>'sequence' ~ '^[1-9][0-9]{0,3}$'
      AND b->>'schemaVersion'='1' AND b->>'periodId'=NEW."entityId" AND b->>'revision' ~ '^[1-9][0-9]{0,9}$') IS NOT TRUE THEN
    RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_INVALID' USING ERRCODE='23514';
  END IF;
  n:=jsonb_array_length(entries); seq:=(NEW."details"->>'sequence')::integer;
  IF n<1 OR n>100 OR seq>1000 THEN RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT id,status,revision,"startsAt","endsAt" INTO p FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."entityId" FOR UPDATE;
  IF NOT FOUND OR p.status::text NOT IN ('OPEN','REOPENED') OR p.revision::text<>b->>'revision' OR p."endsAt">(clock_timestamp() AT TIME ZONE 'UTC') THEN
    RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_PERIOD_CONFLICT' USING ERRCODE='23514';
  END IF;
  SELECT id,("details"->>'sequence')::integer AS sequence INTO previous FROM public."AuditLog"
    WHERE "action"='MONTHLY_WORK_FINAL_RELEASE_V1' AND "entityId"=p.id ORDER BY ("details"->>'sequence')::integer DESC LIMIT 1;
  IF FOUND THEN
    IF seq<>previous.sequence+1 OR NEW."details"->>'previousReleaseId' IS DISTINCT FROM previous.id THEN RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_HISTORY_CONFLICT' USING ERRCODE='23514'; END IF;
  ELSE
    IF seq<>1 OR NEW."details"->'previousReleaseId' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_HISTORY_CONFLICT' USING ERRCODE='23514'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(entries) e WHERE (jsonb_typeof(e)='object' AND e->>'employeeUserId' ~ '^[a-zA-Z0-9_-]{1,128}$' AND e->>'snapshotId' ~ '^[a-zA-Z0-9_-]{1,128}$' AND e->>'evidenceKey' ~ '^[a-f0-9]{64}$') IS NOT TRUE)
    OR (SELECT count(DISTINCT e->>'employeeUserId') FROM jsonb_array_elements(entries) e)<>n
    OR (SELECT count(DISTINCT e->>'snapshotId') FROM jsonb_array_elements(entries) e)<>n THEN
    RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_INVALID' USING ERRCODE='23514';
  END IF;
  -- Employment columns are civil dates, period bounds are UTC timestamps.
  SELECT count(*) INTO matched FROM public."EmployeeProfile" ep
    WHERE ep."hireDate"<p."endsAt"+interval '210 minutes' AND (ep."terminationDate" IS NULL OR ep."terminationDate">=p."startsAt"+interval '210 minutes');
  IF matched<>n THEN RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_ROSTER_CONFLICT' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO matched FROM jsonb_array_elements(entries) e
    JOIN public."MonthlyWorkReviewSnapshot" s ON s.id=e->>'snapshotId' AND s."employeeUserId"=e->>'employeeUserId' AND s."evidenceKey"=e->>'evidenceKey'
    JOIN public."EmployeeProfile" ep ON ep."userId"=s."employeeUserId"
    WHERE s."periodId"=p.id AND s."periodRevision"=p.revision AND s."reviewerUserId"<>s."employeeUserId"
      AND s."payload"#>'{candidate,blockers}'='[]'::jsonb
      AND ep."hireDate"<p."endsAt"+interval '210 minutes' AND (ep."terminationDate" IS NULL OR ep."terminationDate">=p."startsAt"+interval '210 minutes');
  IF matched<>n THEN RAISE EXCEPTION 'MONTHLY_FINAL_RELEASE_ROSTER_CONFLICT' USING ERRCODE='23514'; END IF;
  -- Live evidence and cryptographic hash are rechecked in the authorized
  -- Serializable service and again at export. SQL cannot compute them here.
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_final_worktime_release_guard BEFORE INSERT OR UPDATE OR DELETE ON public."AuditLog" FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_final_worktime_release();
COMMIT;
