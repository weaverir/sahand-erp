import test from "node:test";
import assert from "node:assert/strict";
import { aggregateMonthlyWork } from "../modules/attendance/monthly-work-aggregation";
const i = (a: number, b: number) => ({
  startAt: new Date(Date.UTC(2026, 10, 20, 0, a)).toISOString(),
  endAt: new Date(Date.UTC(2026, 10, 20, 0, b)).toISOString(),
});
function holiday(actual: ReturnType<typeof i>[], scheduled: ReturnType<typeof i>[]) {
  return aggregateMonthlyWork([{ workDate: "2026-11-20", dayKind: "FRIDAY",
    required: scheduled, holidayScheduled: scheduled,
    attendance: actual, holidayAttendance: actual, approvedLeave: [] }]);
}
test("5h scheduled, 7h presence -> 5h holiday + 2h holiday overtime", () => {
  const r = holiday([i(0,420)], [i(0,300)]);
  assert.equal(r.holidayWorkMinutes,300);
  assert.equal(r.holidayOvertimeMinutes,120);
});
test("3h presence with 5h scheduled -> 3h holiday + 0 overtime", () => {
  const r = holiday([i(0,180)], [i(0,300)]);
  assert.equal(r.holidayWorkMinutes,180);
  assert.equal(r.holidayOvertimeMinutes,0);
});
test("day off: all presence is holiday overtime", () => {
  const r = holiday([i(0,180)], []);
  assert.equal(r.holidayWorkMinutes,0);
  assert.equal(r.holidayOvertimeMinutes,180);
});
test("duplicate intervals never inflate holiday overtime", () => {
  const r = holiday([i(0,420),i(0,420)], [i(0,300),i(0,300)]);
  assert.equal(r.holidayWorkMinutes,300);
  assert.equal(r.holidayOvertimeMinutes,120);
});
test("regular days do not produce holiday totals", () => {
  const r = aggregateMonthlyWork([{workDate:"2026-11-21",required:[],attendance:[i(0,180)],approvedLeave:[]}]);
  assert.equal(r.holidayWorkMinutes,0);
  assert.equal(r.holidayOvertimeMinutes,0);
});
