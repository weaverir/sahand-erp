import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEarlyReturn } from '../modules/attendance/leave-early-return-policy';
import { calculateScheduledLeaveSnapshot, calculateScheduledLeaveMinutes } from '../modules/attendance/leave-duration-policy';
const at = (s: string) => new Date(`2026-11-${s}:00Z`);
const startAt = at('28T03:30'), endAt = at('30T11:30');
const interval = (a: string,b: string) => ({startAt:at(a).toISOString(),endAt:at(b).toISOString()});
const schedule={version:1,minutes:960,intervals:[interval('28T03:30','28T11:30'),interval('30T03:30','30T11:30')]};
const calculate=(returnedAt: Date, evidence:unknown=schedule, approvedMinutes=960)=>calculateEarlyReturn({startAt,endAt,returnedAt,approvedMinutes,schedule:evidence});
test('early return after four working hours refunds only twelve unused hours, not elapsed weekend time',()=>{
  assert.deepEqual(calculate(at('28T07:30')),{usedMinutes:240,refundedMinutes:720});
});
test('return on holiday or between shifts refunds only subsequent charged intervals',()=>{
  assert.deepEqual(calculate(at('29T06:30')),{usedMinutes:480,refundedMinutes:480});
});
test('return at start refunds everything; end and outside never trigger',()=>{
  assert.deepEqual(calculate(startAt),{usedMinutes:0,refundedMinutes:960});
  for(const date of [new Date(startAt.getTime()-1),endAt,new Date(endAt.getTime()+1),new Date(NaN)]) assert.equal(calculate(date),null);
});
test('seconds are conservative; used and refunded always conserve original debit',()=>{
  for(const offset of [1,59000,60000,60001]){const r=calculate(new Date(startAt.getTime()+offset))!; assert.equal(r.usedMinutes,Math.ceil(offset/60000));assert.equal(r.usedMinutes+r.refundedMinutes,960);}
  assert.deepEqual(calculate(new Date(endAt.getTime()-1)),{usedMinutes:960,refundedMinutes:0});
});
test('missing, overlapping, unsorted, out-of-range, mismatched totals and malformed snapshot are denied',()=>{
  for(const evidence of [null,{}, {...schedule,version:2}, {...schedule,minutes:900}, {...schedule,intervals:[...schedule.intervals,schedule.intervals[0]]}, {...schedule,intervals:[...schedule.intervals].reverse()}, {...schedule,intervals:[interval('27T03:30','28T11:30')]}, {...schedule,intervals:[{startAt:'bad',endAt:'bad'}]}, {...schedule,intervals:[]}]) assert.equal(calculate(at('28T07:30'),evidence),null);
  assert.equal(calculate(at('28T07:30'),schedule,480),null);
});
test('same existing duration engine snapshots exact clipped work intervals; excluded holiday contributes nothing',()=>{
  const days=[{date:'2026-11-28',scheduleFound:true,isHoliday:false,isWorkingDayOverride:null,segments:[{startsAt:startAt,endsAt:at('28T11:30')}]},{date:'2026-11-29',scheduleFound:true,isHoliday:true,isWorkingDayOverride:null,segments:[{startsAt:at('29T03:30'),endsAt:at('29T11:30')}]},{date:'2026-11-30',scheduleFound:true,isHoliday:false,isWorkingDayOverride:null,segments:[{startsAt:at('30T03:30'),endsAt:endAt}]}];
  assert.deepEqual(calculateScheduledLeaveSnapshot(startAt,endAt,days),schedule);
  assert.equal(calculateScheduledLeaveMinutes(startAt,endAt,days),960);
});
