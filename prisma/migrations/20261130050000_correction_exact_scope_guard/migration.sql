BEGIN;
-- Additive migration: candidate passed isolated PostgreSQL 18.6 tests.
-- Existing monthly guard remains installed. UTC timestamp columns verified in audit.
CREATE FUNCTION public.sahand_guard_correction_exact_scope() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $guard$
DECLARE
  old_record text; new_record text;
  old_point timestamp; new_point timestamp;
  r record; p record;
  lo timestamp; hi timestamp;
  rlo timestamp; rhi timestamp;
  evlo timestamp; evhi timestamp;
  adjlo timestamp; adjhi timestamp;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    old_record := OLD."attendanceRecordId";
    IF OLD."status"::text = 'APPROVED' THEN old_point := OLD."proposedOccurredAt"; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_record := NEW."attendanceRecordId";
    IF NEW."status"::text IN ('PENDING','APPROVED') THEN new_point := NEW."proposedOccurredAt"; END IF;
  END IF;
  -- Lock both parents in stable order. Rejection does not apply a pending proposal.
  FOR r IN SELECT * FROM public."AttendanceRecord"
      WHERE "id" IN (old_record,new_record) ORDER BY "id" FOR UPDATE LOOP
    rlo := (r."workDate"::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
    rhi := ((r."workDate"+1)::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC';
    SELECT min("occurredAt"),max("occurredAt") INTO evlo,evhi FROM public."AttendanceEvent" WHERE "attendanceRecordId"=r."id";
    SELECT min("proposedOccurredAt"),max("proposedOccurredAt") INTO adjlo,adjhi FROM public."AttendanceAdjustment"
      WHERE "attendanceRecordId"=r."id" AND "status"::text='APPROVED';
    lo := LEAST(lo,rlo-interval '1 day',r."scheduledStartAt",r."firstCheckInAt",r."lastCheckOutAt",evlo,adjlo);
    hi := GREATEST(hi,rhi+interval '1 day',r."scheduledEndAt",r."firstCheckInAt"+interval '1 millisecond',r."lastCheckOutAt"+interval '1 millisecond',evhi+interval '1 millisecond',adjhi+interval '1 millisecond');
  END LOOP;
  -- If parent was missing, a cascade may be in progress. Do not authorize any
  -- new or moved adjustment. Existing DELETE guard and FK still apply.
  IF TG_OP <> 'DELETE' AND NOT EXISTS (SELECT 1 FROM public."AttendanceRecord" WHERE "id"=new_record) THEN
    RAISE EXCEPTION 'CORRECTION_PARENT_MISSING' USING ERRCODE='23514';
  END IF;
  lo := LEAST(lo,old_point,new_point);
  hi := GREATEST(hi,old_point+interval '1 millisecond',new_point+interval '1 millisecond');
  IF lo IS NOT NULL AND hi IS NOT NULL THEN
    FOR p IN SELECT "id","status" FROM public."AttendanceMonthlyPeriod"
      WHERE "startsAt" < hi AND "endsAt" > lo ORDER BY "startsAt","id" FOR UPDATE LOOP
      IF p."status"::text='CLOSED' THEN
        RAISE EXCEPTION 'HR_MONTHLY_PERIOD_CLOSED' USING ERRCODE='23514';
      END IF;
    END LOOP;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $guard$;
CREATE TRIGGER sahand_correction_exact_scope_guard
BEFORE INSERT OR UPDATE OR DELETE ON public."AttendanceAdjustment"
FOR EACH ROW EXECUTE FUNCTION public.sahand_guard_correction_exact_scope();

COMMIT;
