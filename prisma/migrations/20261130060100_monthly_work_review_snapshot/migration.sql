BEGIN;
CREATE TABLE "MonthlyWorkReviewSnapshot" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "periodId" TEXT NOT NULL REFERENCES "AttendanceMonthlyPeriod"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "employeeUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "reviewerUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
  "periodRevision" INTEGER NOT NULL,
  "evidenceKey" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "calculatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MonthlyWorkReviewSnapshot_evidence_check" CHECK (
    "periodRevision" >= 1 AND "employeeUserId" <> "reviewerUserId" AND "evidenceKey" ~ '^[a-f0-9]{64}$' AND
    (jsonb_typeof("payload") = 'object' AND "payload"->>'periodId' = "periodId" AND "payload"->>'employeeUserId' = "employeeUserId" AND
     "payload"->>'periodRevision' = "periodRevision"::text AND "payload"->>'schemaVersion' = '1' AND
     "payload"->>'reviewOnly' = 'true' AND "payload"->>'payrollIntegrated' = 'false' AND
     "payload"#>'{candidate,blockers}' = '[]'::jsonb) IS TRUE
  )
);
CREATE UNIQUE INDEX "MonthlyWorkReviewSnapshot_scope_key" ON "MonthlyWorkReviewSnapshot"("periodId", "employeeUserId", "periodRevision", "evidenceKey");
CREATE INDEX "MonthlyWorkReviewSnapshot_reviewerUserId_idx" ON "MonthlyWorkReviewSnapshot"("reviewerUserId");
CREATE FUNCTION public.sahand_guard_monthly_review_snapshot() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p record;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'MONTHLY_REVIEW_SNAPSHOT_IMMUTABLE' USING ERRCODE='23514'; END IF;
  SELECT status,revision,"endsAt" INTO p FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."periodId" FOR UPDATE;
  IF NOT FOUND OR p.status::text NOT IN ('OPEN','REOPENED') OR p.revision<>NEW."periodRevision" OR NEW."calculatedAt"<p."endsAt" OR NEW."calculatedAt">(clock_timestamp() AT TIME ZONE 'UTC') THEN
    RAISE EXCEPTION 'MONTHLY_REVIEW_SNAPSHOT_PERIOD_CONFLICT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_monthly_review_snapshot_guard BEFORE INSERT OR UPDATE OR DELETE ON "MonthlyWorkReviewSnapshot" FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_monthly_review_snapshot();
COMMIT;
