import assert from "node:assert/strict";
import test from "node:test";
import { calculateDailyWork, calculateExactDailyCoverage, roundDailyCoverage, type MinuteInterval } from "../modules/attendance/monthly-work-policy";
import { calculateDailyDeficit, previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { calculateAttendance, type AttendancePunch } from "../modules/attendance/attendance-calculator";

const base = Date.parse("2026-11-28T07:00:00+03:30");
const minute = 60_000;
const interval = (a: number, b: number): MinuteInterval => ({startAt: new Date(base+a).toISOString(),endAt: new Date(base+b).toISOString()});
const minutes = (a: number, b: number) => interval(a*minute,b*minute);

test("legacy late compensation remains unchanged while shared exact preview separates outside presence", () => {
  const punches: AttendancePunch[] = [
    {type:"CHECK_IN",occurredAt:interval(30*minute,480*minute).startAt},
    {type:"CHECK_OUT",occurredAt:interval(30*minute,510*minute).endAt},
  ];
  const legacy = calculateAttendance({punches,requiredMinutes:480,scheduledStartAt:minutes(0,480).startAt,scheduledEndAt:minutes(0,480).endAt});
  const input = {required:[minutes(0,480)],attendance:legacy.presenceIntervals,approvedLeave:[]};
  const detail = calculateDailyDeficit(input);
  assert.equal(legacy.deficitMinutes,0);
  assert.equal(detail.milliseconds.late,30*minute);
  assert.equal(detail.milliseconds.outsideShiftPresence,30*minute);
  assert.equal(detail.legacyUncoveredMinutes,30);
  assert.equal(calculateDailyWork(input,true).uncoveredMinutes,30);
});

test("shared millisecond calculation preserves presence-first overlap and independent flooring", () => {
  const input = {required:[minutes(0,2)],attendance:[interval(0,59_999)],approvedLeave:[interval(59_998,120_000)]};
  const exact = calculateExactDailyCoverage(input,true,true);
  assert.equal(exact.inShiftPresence,59_999);
  assert.equal(exact.approvedLeave,60_001);
  assert.equal(exact.leavePresenceOverlap,1);
  assert.equal(exact.uncovered,0);
  assert.deepEqual(roundDailyCoverage(exact),{requiredMinutes:2,workedMinutes:0,leaveCoveredMinutes:1,coveredMinutes:1,uncoveredMinutes:1});
  assert.deepEqual(calculateDailyWork(input,true),roundDailyCoverage(exact));
  assert.deepEqual(calculateDailyDeficit(input),{milliseconds:exact,legacyUncoveredMinutes:1,roundingOnlyMinutes:1});
  const row = previewDailyDeficits([{...input,workDate:"2026-11-28"}],new Date(base+3*minute)).rows[0];
  assert.equal(row.status,"REVIEW_REQUIRED");
  assert.equal(row.detail,null);
  assert.throws(()=>calculateDailyWork(input));
});

test("legacy union of overlapping duty stays compatible; diagnostic still rejects ambiguous duty", () => {
  const input = {required:[minutes(0,120),minutes(60,180)],attendance:[minutes(0,180)],approvedLeave:[]};
  assert.equal(calculateDailyWork(input).workedMinutes,180);
  assert.throws(()=>calculateDailyDeficit(input),/Overlapping required intervals/);
  assert.equal(calculateDailyDeficit({...input,required:[minutes(0,60),minutes(60,180)]}).milliseconds.required,180*minute);
});

test("exact half-open boundaries separate split-shift gaps and do not round each punch", () => {
  const input = {required:[minutes(0,1),minutes(2,3)],attendance:[interval(0,30_001),interval(30_002,60_000),minutes(1,2),interval(120_000,180_000)],approvedLeave:[]};
  const detail = calculateDailyDeficit(input);
  assert.equal(detail.milliseconds.internalGap,1);
  assert.equal(detail.milliseconds.outsideShiftPresence,minute);
  assert.equal(detail.milliseconds.inShiftPresence,2*minute-1);
  assert.equal(calculateDailyWork(input,true).uncoveredMinutes,1);
});

test("1,000 randomized sub-minute cases match independent endpoint sweep oracle", () => {
  let seed = 0x04b3;
  const random = (n:number) => {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  const generate = () => Array.from({length:random(6)},()=>{const a=random(450_000)-45_000;return interval(a,a+1+random(140_000));});
  for(let k=0;k<1000;k++){
    const required=[minutes(0,2),minutes(3,6)], attendance=generate(), approvedLeave=generate();
    const input={required,attendance,approvedLeave};
    const lists=[required,attendance,approvedLeave].map(items=>items.map(i=>[Date.parse(i.startAt),Date.parse(i.endAt)]));
    const boundaries=[...new Set(lists.flat(2))].sort((a,b)=>a-b);
    let worked=0,leave=0,uncovered=0,presence=0,overlap=0;
    for(let i=0;i<boundaries.length-1;i++){
      const a=boundaries[i],b=boundaries[i+1],len=b-a;
      const [r,p,l]=lists.map(items=>items.some(([s,e])=>s<=a&&a<e));
      if(p)presence+=len;
      if(!r)continue;
      if(p){worked+=len;if(l)overlap+=len;}
      else if(l)leave+=len;
      else uncovered+=len;
    }
    const result=calculateDailyDeficit(input);
    assert.equal(result.milliseconds.inShiftPresence,worked);
    assert.equal(result.milliseconds.approvedLeave,leave);
    assert.equal(result.milliseconds.uncovered,uncovered);
    assert.equal(result.milliseconds.outsideShiftPresence,presence-worked);
    assert.equal(result.milliseconds.leavePresenceOverlap,overlap);
    assert.equal(calculateDailyWork(input,true).uncoveredMinutes,5-Math.floor(worked/minute)-Math.floor(leave/minute));
  }
});
