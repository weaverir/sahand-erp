-- Sahand ERP: database-enforced closed-month immutability.
-- BEFORE ROW triggers lock affected period rows using FOR UPDATE. A concurrent
-- close must acquire the same row lock, preventing a write/close race.
-- Do not remove these guards while closed periods exist.
CREATE OR REPLACE FUNCTION sahand_guard_monthly_interval(p_start timestamptz, p_end timestamptz)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_start >= p_end THEN RETURN; END IF;
  FOR p IN
    SELECT "id", "status" FROM "AttendanceMonthlyPeriod"
    WHERE "startsAt" < p_end AND "endsAt" > p_start
    ORDER BY "startsAt", "id" FOR UPDATE
  LOOP
    IF p.status::text = 'CLOSED' THEN
      RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED' USING ERRCODE = '23514';
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION sahand_guard_monthly_key(p_year integer, p_month integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF p_year IS NULL OR p_month IS NULL THEN RETURN; END IF;
  FOR p IN SELECT "status" FROM "AttendanceMonthlyPeriod"
    WHERE "jalaliYear"=p_year AND "jalaliMonth"=p_month FOR UPDATE
  LOOP
    IF p.status::text='CLOSED' THEN
      RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED' USING ERRCODE='23514';
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION sahand_guard_monthly_row()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  item jsonb;
  olditem jsonb;
  tbl text := TG_TABLE_NAME;
  d date;
  d2 date;
  a timestamptz;
  b timestamptz;
  parent record;
  k text;
BEGIN
  IF TG_OP = 'INSERT' THEN item := to_jsonb(NEW);
  ELSIF TG_OP = 'DELETE' THEN item := to_jsonb(OLD);
  ELSE item := to_jsonb(NEW); olditem := to_jsonb(OLD); END IF;

  IF tbl = 'MonthlyWorkSummary' THEN
    SELECT "startsAt", "endsAt" INTO parent FROM "AttendanceMonthlyPeriod" WHERE "id"=item->>'periodId';
    PERFORM sahand_guard_monthly_interval(parent."startsAt",parent."endsAt");
  ELSIF tbl = 'AttendanceRecord' THEN
    d := (item->>'workDate')::date;
    PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',
      ((d+2)::timestamp AT TIME ZONE 'Asia/Tehran'));
  ELSIF tbl IN ('AttendanceEvent','AttendanceVerification','AttendanceAdjustment') THEN
    IF tbl='AttendanceEvent' THEN k:=item->>'attendanceRecordId';
    ELSIF tbl='AttendanceAdjustment' THEN k:=item->>'attendanceRecordId';
    ELSE SELECT "attendanceRecordId" INTO k FROM "AttendanceEvent" WHERE "id"=item->>'attendanceEventId'; END IF;
    SELECT "workDate" INTO d FROM "AttendanceRecord" WHERE "id"=k;
    IF d IS NOT NULL THEN
      PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',
        ((d+2)::timestamp AT TIME ZONE 'Asia/Tehran'));
    END IF;
    IF item ? 'occurredAt' AND item->>'occurredAt' IS NOT NULL THEN
      a := (item->>'occurredAt')::timestamptz;
      PERFORM sahand_guard_monthly_interval(a,a+interval '1 second');
    END IF;
  ELSIF tbl='EmployeeShiftSchedule' THEN
    d:=(item->>'weekStartDate')::date;
    PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',
      ((d+9)::timestamp AT TIME ZONE 'Asia/Tehran'));
  ELSIF tbl='EmployeeShiftScheduleSegment' THEN
    a:=(item->>'startsAt')::timestamptz; b:=(item->>'endsAt')::timestamptz;
    PERFORM sahand_guard_monthly_interval(a,b);
    SELECT "weekStartDate" INTO d FROM "EmployeeShiftSchedule" WHERE "id"=item->>'scheduleId';
    IF d IS NOT NULL THEN PERFORM sahand_guard_monthly_interval(
      (d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',((d+9)::timestamp AT TIME ZONE 'Asia/Tehran')); END IF;
  ELSIF tbl='EmployeeShiftScheduleRevision' THEN
    SELECT "weekStartDate" INTO d FROM "EmployeeShiftSchedule" WHERE "id"=item->>'scheduleId';
    IF d IS NOT NULL THEN PERFORM sahand_guard_monthly_interval(
      (d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',((d+9)::timestamp AT TIME ZONE 'Asia/Tehran')); END IF;
  ELSIF tbl='ShiftAssignment' THEN
    d:=(item->>'validFrom')::date;
    d2:=NULLIF(item->>'validTo','')::date;
    PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',
      COALESCE(((d2+2)::timestamp AT TIME ZONE 'Asia/Tehran'), '2600-01-01'::timestamptz));
  ELSIF tbl='HolidayCalendarDay' THEN
    d:=(item->>'date')::date;
    PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran'),
      ((d+1)::timestamp AT TIME ZONE 'Asia/Tehran'));
  ELSIF tbl='HolidayCalendar' THEN
    -- Calendar activation affects every day of its Jalali year.
    FOR parent IN SELECT "status" FROM "AttendanceMonthlyPeriod"
      WHERE "jalaliYear"=(item->>'jalaliYear')::integer FOR UPDATE LOOP
      IF parent.status::text='CLOSED' THEN RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED' USING ERRCODE='23514'; END IF;
    END LOOP;
  ELSIF tbl='LeaveRequest' THEN
    a:=(item->>'startAt')::timestamptz; b:=(item->>'endAt')::timestamptz;
    PERFORM sahand_guard_monthly_interval(a,b);
  ELSIF tbl='LeaveApprovalStep' THEN
    SELECT "startAt","endAt" INTO parent FROM "LeaveRequest" WHERE "id"=item->>'leaveRequestId';
    PERFORM sahand_guard_monthly_interval(parent."startAt",parent."endAt");
  ELSIF tbl='LeaveLedgerEntry' THEN
    PERFORM sahand_guard_monthly_key((item->>'jalaliYear')::integer,(item->>'jalaliMonth')::integer);
  ELSIF tbl='LeaveOpeningBalance' THEN
    -- Opening balance can affect all subsequent closed months.
    FOR parent IN SELECT "status" FROM "AttendanceMonthlyPeriod" WHERE
      "jalaliYear">(item->>'startJalaliYear')::integer OR
      ("jalaliYear"=(item->>'startJalaliYear')::integer AND "jalaliMonth">=(item->>'startJalaliMonth')::integer)
      FOR UPDATE LOOP
      IF parent.status::text='CLOSED' THEN RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED' USING ERRCODE='23514'; END IF;
    END LOOP;
  ELSIF tbl='EmployeeProfile' THEN
    IF TG_OP='UPDATE' AND item->>'hireDate'=olditem->>'hireDate' AND
      item->>'terminationDate' IS NOT DISTINCT FROM olditem->>'terminationDate' THEN
      RETURN NEW;
    END IF;
    d:=(item->>'hireDate')::date;
    PERFORM sahand_guard_monthly_interval(d::timestamp AT TIME ZONE 'Asia/Tehran',
      COALESCE(((NULLIF(item->>'terminationDate','')::date+1)::timestamp AT TIME ZONE 'Asia/Tehran'), '2600-01-01'::timestamptz));
  ELSIF tbl IN ('WorkShift','WorkShiftDay') THEN
    -- Historical shift templates are versioned; editing an existing template
    -- can affect previously closed periods. Allow creation of NEW versions.
    IF TG_OP <> 'INSERT' THEN
      FOR parent IN SELECT "status" FROM "AttendanceMonthlyPeriod" WHERE "status"='CLOSED' FOR UPDATE LOOP
        RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED: version shift templates instead' USING ERRCODE='23514';
      END LOOP;
    END IF;
  END IF;

  -- Updates must check the OLD scope too (moving a record out of a closed month).
  IF TG_OP='UPDATE' AND olditem IS DISTINCT FROM item THEN
    -- Prevent bypass via changing date/parent identifiers by running the same
    -- trigger function on the old row with a session-local recursion guard.
    IF current_setting('sahand.monthly_old_checked',true) IS DISTINCT FROM 'yes' THEN
      PERFORM set_config('sahand.monthly_old_checked','yes',true);
      BEGIN
        -- Keyed tables: OLD values must be checked independently.
        IF tbl='AttendanceRecord' THEN
          d:=(olditem->>'workDate')::date;
          PERFORM sahand_guard_monthly_interval((d::timestamp AT TIME ZONE 'Asia/Tehran')-interval '1 day',((d+2)::timestamp AT TIME ZONE 'Asia/Tehran'));
        ELSIF tbl='LeaveRequest' THEN
          PERFORM sahand_guard_monthly_interval((olditem->>'startAt')::timestamptz,(olditem->>'endAt')::timestamptz);
        ELSIF tbl='EmployeeShiftScheduleSegment' THEN
          PERFORM sahand_guard_monthly_interval((olditem->>'startsAt')::timestamptz,(olditem->>'endsAt')::timestamptz);
        ELSIF tbl='HolidayCalendarDay' THEN
          d:=(olditem->>'date')::date;
          PERFORM sahand_guard_monthly_interval(d::timestamp AT TIME ZONE 'Asia/Tehran',(d+1)::timestamp AT TIME ZONE 'Asia/Tehran');
        ELSIF tbl='LeaveLedgerEntry' THEN
          PERFORM sahand_guard_monthly_key((olditem->>'jalaliYear')::integer,(olditem->>'jalaliMonth')::integer);
        ELSIF tbl='MonthlyWorkSummary' THEN
          SELECT "startsAt","endsAt" INTO parent FROM "AttendanceMonthlyPeriod" WHERE "id"=olditem->>'periodId';
          PERFORM sahand_guard_monthly_interval(parent."startsAt",parent."endsAt");
        END IF;
      EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('sahand.monthly_old_checked','',true);
        RAISE;
      END;
      PERFORM set_config('sahand.monthly_old_checked','',true);
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;

CREATE TRIGGER sahand_monthly_guard_monthlyworksummary BEFORE INSERT OR UPDATE OR DELETE ON "MonthlyWorkSummary" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_attendancerecord BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceRecord" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_attendanceevent BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceEvent" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_attendanceverification BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceVerification" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_attendanceadjustment BEFORE INSERT OR UPDATE OR DELETE ON "AttendanceAdjustment" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_employeeshiftschedule BEFORE INSERT OR UPDATE OR DELETE ON "EmployeeShiftSchedule" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_employeeshiftschedulesegment BEFORE INSERT OR UPDATE OR DELETE ON "EmployeeShiftScheduleSegment" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_employeeshiftschedulerevision BEFORE INSERT OR UPDATE OR DELETE ON "EmployeeShiftScheduleRevision" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_shiftassignment BEFORE INSERT OR UPDATE OR DELETE ON "ShiftAssignment" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_holidaycalendarday BEFORE INSERT OR UPDATE OR DELETE ON "HolidayCalendarDay" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_holidaycalendar BEFORE INSERT OR UPDATE OR DELETE ON "HolidayCalendar" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_leaverequest BEFORE INSERT OR UPDATE OR DELETE ON "LeaveRequest" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_leaveapprovalstep BEFORE INSERT OR UPDATE OR DELETE ON "LeaveApprovalStep" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_leaveledgerentry BEFORE INSERT OR UPDATE OR DELETE ON "LeaveLedgerEntry" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_leaveopeningbalance BEFORE INSERT OR UPDATE OR DELETE ON "LeaveOpeningBalance" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_employeeprofile BEFORE INSERT OR UPDATE OR DELETE ON "EmployeeProfile" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_workshift BEFORE INSERT OR UPDATE OR DELETE ON "WorkShift" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();

CREATE TRIGGER sahand_monthly_guard_workshiftday BEFORE INSERT OR UPDATE OR DELETE ON "WorkShiftDay" FOR EACH ROW EXECUTE FUNCTION sahand_guard_monthly_row();
