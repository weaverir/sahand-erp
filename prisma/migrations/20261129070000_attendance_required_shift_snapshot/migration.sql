-- Additive: historical attendance has no reconstructed evidence.
ALTER TABLE "AttendanceRecord" ADD COLUMN "requiredShiftSnapshot" JSONB;
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_requiredShiftSnapshot_object_check"
  CHECK ("requiredShiftSnapshot" IS NULL OR jsonb_typeof("requiredShiftSnapshot") = 'object');

-- Prevent ordinary edits, corrections, and raw updates from replacing or
-- retroactively manufacturing the original schedule evidence. Preserve all
-- existing monthly guards and the normal event/approval update paths.
CREATE FUNCTION sahand_guard_attendance_shift_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."requiredShiftSnapshot" IS DISTINCT FROM OLD."requiredShiftSnapshot" OR
     (OLD."requiredShiftSnapshot" IS NOT NULL AND (
       NEW."employeeAssignmentId" IS DISTINCT FROM OLD."employeeAssignmentId" OR
       NEW."workDate" IS DISTINCT FROM OLD."workDate" OR
       NEW."timeZone" IS DISTINCT FROM OLD."timeZone" OR
       NEW."shiftAssignmentId" IS DISTINCT FROM OLD."shiftAssignmentId" OR
       NEW."exceptionalShiftId" IS DISTINCT FROM OLD."exceptionalShiftId" OR
       NEW."requiredMinutes" IS DISTINCT FROM OLD."requiredMinutes" OR
       NEW."scheduledStartAt" IS DISTINCT FROM OLD."scheduledStartAt" OR
       NEW."scheduledEndAt" IS DISTINCT FROM OLD."scheduledEndAt")) THEN
    RAISE EXCEPTION 'ATTENDANCE_SHIFT_SNAPSHOT_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sahand_attendance_shift_snapshot_immutable BEFORE UPDATE ON "AttendanceRecord"
FOR EACH ROW EXECUTE FUNCTION sahand_guard_attendance_shift_snapshot();
