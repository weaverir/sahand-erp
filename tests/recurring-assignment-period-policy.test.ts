import assert from "node:assert/strict";
import test from "node:test";
import { recurringAssignmentAffectedInterval } from "../modules/shifts/recurring-assignment-period-policy";
import { assertMonthlyPeriodWritable, overlapsMonthlyPeriod } from "../modules/attendance/monthly-period-lock-policy";
import { getJalaliMonthBounds } from "../modules/attendance/jalali-monthly-period";

const date = (s: string) => new Date(`${s}T00:00:00.000Z`);

function affectsClosedPeriod(from: string, to: string | null, year: number, month: number): boolean {
  const affected = recurringAssignmentAffectedInterval({ validFrom: date(from), validTo: to === null ? null : date(to) });
  const period = getJalaliMonthBounds(year, month);
  return affected.startsAt < period.endsAt &&
    (affected.endsAt === null || affected.endsAt > period.startsAt);
}

test("one-day assignment includes overnight spill into the next Tehran day", () => {
  const result = recurringAssignmentAffectedInterval({ validFrom: date("2026-11-21"), validTo: date("2026-11-21") });
  assert.equal(result.startsAt.toISOString(), "2026-11-20T20:30:00.000Z");
  assert.equal(result.endsAt?.toISOString(), "2026-11-22T20:30:00.000Z");
});

test("open-ended assignment has no exclusive end", () => {
  const result = recurringAssignmentAffectedInterval({ validFrom: date("2026-11-21"), validTo: null });
  assert.equal(result.endsAt, null);
});

test("invalid assignment bounds are rejected", () => {
  assert.throws(() => recurringAssignmentAffectedInterval({ validFrom: date("2026-11-22"), validTo: date("2026-11-21") }));
  assert.throws(() => recurringAssignmentAffectedInterval({ validFrom: new Date(NaN), validTo: null }));
});

test("last day of Jalali month affects the following month because of overnight spill", () => {
  const first = getJalaliMonthBounds(1405, 9).startsAt;
  const firstDayUtc = new Date(first.getTime() + 210 * 60_000);
  const lastDayUtc = new Date(firstDayUtc.getTime() - 86_400_000);
  const lastDate = lastDayUtc.toISOString().slice(0, 10);
  assert.equal(affectsClosedPeriod(lastDate, lastDate, 1405, 9), true);
});

test("half-open interval touching month boundary does not overlap", () => {
  const p = getJalaliMonthBounds(1405, 9);
  assert.equal(overlapsMonthlyPeriod(new Date(p.startsAt.getTime() - 60_000), p.startsAt, p.startsAt, p.endsAt), false);
});

test("CLOSED is rejected while other period states remain writable", () => {
  assert.throws(() => assertMonthlyPeriodWritable("CLOSED"), (e: unknown) => e instanceof Error && "statusCode" in e && e.statusCode === 409);
  assert.doesNotThrow(() => assertMonthlyPeriodWritable(null));
  assert.doesNotThrow(() => assertMonthlyPeriodWritable("OPEN"));
});
