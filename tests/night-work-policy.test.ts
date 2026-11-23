import assert from "node:assert/strict";
import test from "node:test";
import { calculateNightWorkMinutes as night } from "../modules/attendance/night-work-policy";
const i = (startAt: string, endAt: string) => ({ startAt, endAt });
// Tehran is UTC+03:30 for the dates used here.
test("day shift is not night work", () => assert.equal(night([i("2026-11-22T03:30:00Z", "2026-11-22T11:30:00Z")]), 0));
test("22:00 to 06:00 counts 480 minutes", () => assert.equal(night([i("2026-11-22T18:30:00Z", "2026-11-23T02:30:00Z")]), 480));
test("18:00 to 02:00 counts four night hours", () => assert.equal(night([i("2026-11-22T14:30:00Z", "2026-11-22T22:30:00Z")]), 240));
test("break is excluded", () => assert.equal(night([i("2026-11-22T18:30:00Z", "2026-11-22T20:30:00Z"), i("2026-11-22T21:00:00Z", "2026-11-23T02:30:00Z")]), 450));
test("overlapping presence counted once", () => assert.equal(night([i("2026-11-22T18:30:00Z", "2026-11-22T20:30:00Z"), i("2026-11-22T19:30:00Z", "2026-11-22T21:30:00Z")]), 180));
test("invalid intervals rejected", () => assert.throws(() => night([i("bad", "2026-11-22T21:30:00Z")])));
