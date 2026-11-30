CREATE TABLE "ExceptionalShift" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "employeeAssignmentId" TEXT NOT NULL REFERENCES "EmployeeAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "workDate" DATE NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "mandatory" BOOLEAN NOT NULL,
  "title" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "version" INTEGER NOT NULL DEFAULT 1,
  "requestedByUserId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewedByUserId" TEXT REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reviewedAt" TIMESTAMP(3),
  "reviewReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ExceptionalShift_review_check" CHECK (("status" = 'PENDING' AND "reviewedByUserId" IS NULL AND "reviewedAt" IS NULL AND "reviewReason" IS NULL AND "version" = 1) OR ("status" IN ('APPROVED','REJECTED') AND "reviewedByUserId" IS NOT NULL AND "reviewedAt" IS NOT NULL AND "reviewReason" IS NOT NULL AND "version" = 2)),
  CONSTRAINT "ExceptionalShift_approval_time_check" CHECK ("status" <> 'APPROVED' OR "reviewedAt" < "workDate"::timestamp - interval '3 hours 30 minutes'),
  CONSTRAINT "ExceptionalShift_interval_check" CHECK ("startsAt" >= "workDate"::timestamp - interval '3 hours 30 minutes' AND "endsAt" <= "workDate"::timestamp + interval '20 hours 30 minutes' AND "endsAt" > "startsAt" AND date_trunc('minute', "startsAt") = "startsAt" AND date_trunc('minute', "endsAt") = "endsAt")
);
CREATE INDEX "ExceptionalShift_employeeAssignmentId_workDate_status_idx" ON "ExceptionalShift"("employeeAssignmentId", "workDate", "status");
CREATE INDEX "ExceptionalShift_workDate_status_idx" ON "ExceptionalShift"("workDate", "status");
CREATE UNIQUE INDEX "ExceptionalShift_active_date_key" ON "ExceptionalShift"("employeeAssignmentId", "workDate") WHERE "status" IN ('PENDING','APPROVED');
ALTER TABLE "AttendanceRecord" ADD COLUMN "exceptionalShiftId" TEXT;
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_exceptionalShiftId_fkey" FOREIGN KEY ("exceptionalShiftId") REFERENCES "ExceptionalShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "AttendanceRecord_exceptionalShiftId_idx" ON "AttendanceRecord"("exceptionalShiftId");

-- Lock the same period rows even for writes outside the API.
CREATE FUNCTION sahand_guard_exceptional_shift_monthly() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    PERFORM sahand_guard_monthly_interval(OLD."workDate"::timestamp AT TIME ZONE 'Asia/Tehran', (OLD."workDate"+1)::timestamp AT TIME ZONE 'Asia/Tehran');
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    PERFORM sahand_guard_monthly_interval(NEW."workDate"::timestamp AT TIME ZONE 'Asia/Tehran', (NEW."workDate"+1)::timestamp AT TIME ZONE 'Asia/Tehran');
    RETURN NEW;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER sahand_monthly_guard_exceptionalshift BEFORE INSERT OR UPDATE OR DELETE ON "ExceptionalShift" FOR EACH ROW EXECUTE FUNCTION sahand_guard_exceptional_shift_monthly();
