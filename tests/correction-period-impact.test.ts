import assert from "node:assert/strict";
import test from "node:test";
import { correctionPeriodImpact } from "../modules/attendance/correction-period-impact";
import { overlapsMonthlyPeriod } from "../modules/attendance/monthly-period-lock-policy";

const d = (s: string) => new Date(s);
const boundary = d("2026-11-21T20:30:00Z");
const nextEnd = d("2026-12-21T20:30:00Z");
const base = { workDate: d("2026-11-21T00:00:00Z"), rawEventTimes: [d("2026-11-21T18:30:00Z"), d("2026-11-21T19:30:00Z")], approvedCorrectionTimes: [], proposedTime: d("2026-11-22T02:30:00Z"), decision: "APPROVED" as const, firstCheckInAt: null, lastCheckOutAt: null, scheduledStartAt: null, scheduledEndAt: null };
const overlapsNext = (interval: { startsAt: Date; endsAt: Date }) => overlapsMonthlyPeriod(interval.startsAt, interval.endsAt, boundary, nextEnd);

test("approval includes proposed overnight timestamp and origin, rejection does not apply proposal", () => {
  const accepted = correctionPeriodImpact(base);
  assert.equal(accepted.affected.startsAt.toISOString(), "2026-11-20T20:30:00.000Z");
  assert.equal(accepted.affected.endsAt.toISOString(), "2026-11-22T02:30:00.001Z");
  assert.ok(overlapsNext(accepted.affected));
  const rejected = correctionPeriodImpact({ ...base, decision: "REJECTED" });
  assert.ok(!overlapsNext(rejected.affected));
  assert.ok(overlapsNext(rejected.lock)); // Existing DB neighbour guard retained.
});
test("old corrected timestamps and stored checkout remain protected even when proposed time moves back", () => {
  const impact = correctionPeriodImpact({ ...base, approvedCorrectionTimes: [d("2026-12-22T01:00:00Z"), null], lastCheckOutAt: d("2026-11-22T05:00:00Z"), proposedTime: d("2026-11-21T19:00:00Z") });
  assert.equal(impact.affected.endsAt.toISOString(), "2026-12-22T01:00:00.001Z");
});
test("point at midnight locks next period; exclusive schedule end alone does not", () => {
  assert.ok(overlapsNext(correctionPeriodImpact({ ...base, proposedTime: boundary }).affected));
  assert.ok(!overlapsNext(correctionPeriodImpact({ ...base, proposedTime: null, scheduledEndAt: boundary }).affected));
});
test("invalid evidence fails closed rather than silently dropping affected periods", () => {
  assert.throws(() => correctionPeriodImpact({ ...base, rawEventTimes: [new Date(NaN)] }));
  assert.throws(() => correctionPeriodImpact({ ...base, workDate: boundary }));
});
