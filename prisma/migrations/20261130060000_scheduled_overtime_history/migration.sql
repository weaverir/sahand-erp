BEGIN;
-- Preserve existing decisions; allow only an explicit, same-scope successor.
ALTER TABLE "ScheduledOvertimeDecision" ADD COLUMN "previousDecisionId" TEXT;
ALTER TABLE "ScheduledOvertimeDecision" ADD CONSTRAINT "ScheduledOvertimeDecision_previousDecisionId_fkey" FOREIGN KEY ("previousDecisionId") REFERENCES "ScheduledOvertimeDecision"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE UNIQUE INDEX "ScheduledOvertimeDecision_previousDecisionId_key" ON "ScheduledOvertimeDecision"("previousDecisionId");
CREATE UNIQUE INDEX "ScheduledOvertimeDecision_version_key" ON "ScheduledOvertimeDecision"("employeeUserId", "workDate", "periodRevision");
CREATE UNIQUE INDEX "ScheduledOvertimeDecision_root_key" ON "ScheduledOvertimeDecision"("employeeUserId", "workDate") WHERE "previousDecisionId" IS NULL;
CREATE INDEX "ScheduledOvertimeDecision_scope_idx" ON "ScheduledOvertimeDecision"("periodId", "employeeUserId", "workDate");
CREATE FUNCTION public.sahand_guard_scheduled_overtime_history() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p record; prior record;
BEGIN
  -- Serialize with the existing period guard. Employee lock also prevents two roots in distinct periods.
  PERFORM 1 FROM public."User" WHERE id=NEW."employeeUserId" FOR UPDATE;
  SELECT id,revision,status INTO p FROM public."AttendanceMonthlyPeriod" WHERE id=NEW."periodId" FOR UPDATE;
  IF NOT FOUND OR p.revision<>NEW."periodRevision" OR p.status::text NOT IN ('OPEN','REOPENED','PENDING_REVIEW') THEN
    RAISE EXCEPTION 'SCHEDULED_OVERTIME_HISTORY_PERIOD_CONFLICT' USING ERRCODE='23514';
  END IF;
  SELECT id,"periodId","periodRevision","evidenceKey" INTO prior FROM public."ScheduledOvertimeDecision"
    WHERE "employeeUserId"=NEW."employeeUserId" AND "workDate"=NEW."workDate" ORDER BY "periodRevision" DESC LIMIT 1;
  IF FOUND THEN
    IF NEW."previousDecisionId" IS DISTINCT FROM prior.id OR NEW."periodId"<>prior."periodId" OR NEW."periodRevision"<=prior."periodRevision" OR NEW."evidenceKey"=prior."evidenceKey" THEN
      RAISE EXCEPTION 'SCHEDULED_OVERTIME_HISTORY_CONFLICT' USING ERRCODE='23514';
    END IF;
  ELSIF NEW."previousDecisionId" IS NOT NULL THEN
    RAISE EXCEPTION 'SCHEDULED_OVERTIME_HISTORY_CONFLICT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sahand_scheduled_overtime_00_history_guard BEFORE INSERT ON "ScheduledOvertimeDecision" FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_scheduled_overtime_history();
-- Only the old one-row uniqueness is replaced. Immutable row and close triggers are untouched.
DROP INDEX "ScheduledOvertimeDecision_scope_key";
DROP INDEX "ScheduledOvertimeDecision_employee_date_key";
COMMIT;
