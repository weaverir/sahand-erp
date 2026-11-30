BEGIN;
ALTER TABLE "SpecialOvertimeDecision" DROP CONSTRAINT "SpecialOvertimeDecision_evidence_check";
ALTER TABLE "SpecialOvertimeDecision" ADD CONSTRAINT "SpecialOvertimeDecision_evidence_check" CHECK (
    "employeeUserId" <> "reviewerUserId" AND "periodRevision" >= 1 AND
    "evidenceKey" ~ '^[a-f0-9]{64}$' AND "dayKind" IN ('FRIDAY','OFFICIAL_HOLIDAY','REST_DAY') AND
    char_length(btrim("reason")) BETWEEN 5 AND 2000 AND
    "candidateMilliseconds" >= 0 AND "selectedMilliseconds" BETWEEN 0 AND "candidateMilliseconds" AND
    "selectedNetMilliseconds" BETWEEN 0 AND "selectedMilliseconds" AND
    "selectedNightNetMilliseconds" BETWEEN 0 AND "selectedNetMilliseconds" AND
    jsonb_typeof("selectedIntervals") = 'array' AND
    CASE WHEN jsonb_typeof("selectedIntervals") = 'array' THEN
      jsonb_array_length("selectedIntervals") <= 100 AND ((jsonb_array_length("selectedIntervals") = 0) = ("selectedMilliseconds" = 0))
    ELSE false END
  );
-- Runs after the existing decision guard (which locks the record and period).
CREATE FUNCTION public.sahand_guard_special_overtime_zero_capacity() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."candidateMilliseconds" = 0 AND NOT EXISTS (
    SELECT 1 FROM public."SpecialOvertimeDecision" d WHERE d."recordId"=NEW."recordId" AND d."civilDate"=NEW."civilDate"
      AND d."workDate"=NEW."workDate" AND d."employeeUserId"=NEW."employeeUserId" AND d."periodId"=NEW."periodId" AND d."periodRevision"<NEW."periodRevision"
  ) THEN
    RAISE EXCEPTION 'SPECIAL_OVERTIME_ZERO_WITHOUT_HISTORY' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_special_overtime_zero_capacity_guard BEFORE INSERT ON "SpecialOvertimeDecision" FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_special_overtime_zero_capacity();
COMMIT;
