import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateAttendance, type AttendancePunch } from "../modules/attendance/attendance-calculator";

const base = Date.parse("2026-11-28T07:00:00+03:30");
const event = (type: AttendancePunch["type"], seconds: number): AttendancePunch => ({
  type, occurredAt: new Date(base + seconds * 1000),
});
const calc = (punches: AttendancePunch[], requiredMinutes = 480) => calculateAttendance({ punches, requiredMinutes });

test("duplicate check-in during break must not turn rest into net work", () => {
  const result = calc([event("CHECK_IN", 0), event("BREAK_START", 10800), event("CHECK_IN", 11700),
    event("BREAK_END", 14400), event("CHECK_OUT", 28800)]);
  assert.equal(result.workedMinutes, 420);
  assert.equal(result.breakMinutes, 60);
  assert.equal(result.requiresReview, true);
  assert.equal(result.isComplete, true);
});

test("duplicate check-in during unclosed break cannot hide unclosed session", () => {
  const result = calc([event("CHECK_IN", 0), event("BREAK_START", 10800), event("CHECK_IN", 11700)]);
  assert.equal(result.workedMinutes, 180);
  assert.equal(result.requiresReview, true);
  assert.equal(result.isComplete, false);
});

test("zero duration session cannot pass as a clean attendance record", () => {
  const result = calc([event("CHECK_IN", 0), event("CHECK_OUT", 0)]);
  assert.equal(result.workedMinutes, 0);
  assert.equal(result.requiresReview, true);
});

test("seconds accumulate across sessions before rounding; no per-segment rounding loss", () => {
  const result = calc([event("CHECK_IN", 0), event("CHECK_OUT", 40), event("CHECK_IN", 100), event("CHECK_OUT", 140)]);
  assert.equal(result.workedMinutes, 1);
  assert.equal(result.requiresReview, false);
});

test("checkout during break records actual closed work only and requires review", () => {
  const result = calc([event("CHECK_IN", 0), event("BREAK_START", 10800), event("CHECK_OUT", 14400)]);
  assert.equal(result.workedMinutes, 180);
  assert.equal(result.breakMinutes, 60);
  assert.equal(result.requiresReview, true);
});

test("open final session never contributes future work or overtime", () => {
  const result = calc([event("CHECK_IN", 0), event("CHECK_OUT", 28800), event("CHECK_IN", 30000)], 420);
  assert.equal(result.workedMinutes, 480);
  assert.equal(result.overtimeMinutes, 0);
  assert.equal(result.isComplete, false);
});

test("2000 deterministic multi-session and overnight scenarios match independent duration totals", () => {
  let state = 0x53a19d;
  const random = (max: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state % max; };
  for (let i = 0; i < 2000; i++) {
    const punches: AttendancePunch[] = [];
    let cursor = random(86400), work = 0, rest = 0;
    const count = 1 + random(4);
    for (let j = 0; j < count; j++) {
      const before = 1 + random(4500), after = 1 + random(4500), pause = 1 + random(2400);
      punches.push(event("CHECK_IN", cursor));
      cursor += before;
      punches.push(event("BREAK_START", cursor));
      cursor += pause;
      punches.push(event("BREAK_END", cursor));
      cursor += after;
      punches.push(event("CHECK_OUT", cursor));
      cursor += 1 + random(3600);
      work += before + after;
      rest += pause;
    }
    const required = random(1441);
    const reversed = [...punches].reverse();
    const original = reversed.map(p => [p.type, (p.occurredAt instanceof Date ? p.occurredAt.getTime() : Date.parse(p.occurredAt))]);
    const result = calc(reversed, required);
    const expected = Math.floor(work / 60);
    assert.equal(result.workedMinutes, expected, `case ${i}`);
    assert.equal(result.breakMinutes, Math.floor(rest / 60), `case ${i}`);
    const paid = Math.floor((work + rest) / 60);
    assert.equal(result.presenceMinutes, paid);
    assert.equal(result.deficitMinutes, Math.max(required - paid, 0));
    assert.equal(result.overtimeMinutes, required === 0 ? 0 : Math.max(paid - required, 0));
    assert.equal(result.isComplete, true);
    assert.equal(result.requiresReview, false);
    assert.deepEqual(reversed.map(p => [p.type, (p.occurredAt instanceof Date ? p.occurredAt.getTime() : Date.parse(p.occurredAt))]), original);
  }
});
