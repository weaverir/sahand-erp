import assert from "node:assert/strict";
import test from "node:test";
import { calculateDeficitCompensation, previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { calculateAttendance } from "../modules/attendance/attendance-calculator";

const m = 60000, base = Date.parse("2026-11-28T07:00:00+03:30");
const span = (a: number, b: number) => ({ startAt: new Date(base + a*m).toISOString(), endAt: new Date(base + b*m).toISOString() });
const duty = [span(0,480)];
test("same-day late compensation matches legacy daily deficit and surplus without duplicate overtime", () => {
  for (const extra of [0,15,30,60]) {
    const attendance = [span(30,480+extra)];
    const c = calculateDeficitCompensation({required:duty,attendance,approvedLeave:[]},attendance);
    const legacy = calculateAttendance({requiredMinutes:480,punches:[{type:"CHECK_IN",occurredAt:attendance[0].startAt},{type:"CHECK_OUT",occurredAt:attendance[0].endAt}]});
    assert.equal(c.compensated,Math.min(30,extra)*m);assert.equal(c.remainingDeficit,legacy.deficitMinutes*m);assert.equal(c.remainingCandidateOvertime,legacy.overtimeMinutes*m);
  }
});
test("approved leave reduces raw deficit before compensation; extra minutes only used once",()=>{
  const attendance=[span(60,510)];const c=calculateDeficitCompensation({required:duty,attendance,approvedLeave:[span(0,45)]},attendance);
  assert.deepEqual(c,{eligibleOutside:30*m,compensated:15*m,remainingDeficit:0,remainingCandidateOvertime:15*m,excludedOutside:0});
});
test("split duty, excluded calendar time, exact fractional minutes and duplicates conserve all time",()=>{
  const attendance=[span(15,260),span(300,480.5)], required=[span(0,240),span(300,480)];
  const c=calculateDeficitCompensation({required,attendance:[...attendance,...attendance],approvedLeave:[]},[span(15,250),span(300,480.5)]);
  assert.deepEqual(c,{eligibleOutside:10.5*m,compensated:10.5*m,remainingDeficit:4.5*m,remainingCandidateOvertime:0,excludedOutside:10*m});
});
test("zero duty, missing eligibility and invented attendance never create compensation or approved overtime",()=>{
  const attendance=[span(30,540)];const input={required:duty,attendance,approvedLeave:[]};
  assert.equal(calculateDeficitCompensation({...input,required:[]},attendance).eligibleOutside,0);
  assert.equal(calculateDeficitCompensation(input,[]).remainingDeficit,30*m);
  assert.throws(()=>calculateDeficitCompensation(input,[span(0,540)]),/actual paid presence/);
  assert.throws(()=>calculateDeficitCompensation({...input,approvedLeave:[span(500,510)]},attendance),/Conflicting/);
});
test("preview does not transfer eligible surplus between dates and withholds unresolved or unfinished rows",()=>{
  const day={workDate:"2026-11-28",required:duty,attendance:[span(30,510)],approvedLeave:[],compensationAttendance:[span(30,510)]};
  const other={...day,workDate:"2026-11-27",required:[span(-1440,-960)],attendance:[],compensationAttendance:[]};
  const rows=previewDailyDeficits([day,other,{...day,unresolvedReasons:["pending"]}],new Date(base+600*m)).rows;
  assert.equal(rows[0].detail?.compensation.remainingDeficit,0);assert.equal(rows[1].detail?.compensation.remainingDeficit,480*m);assert.equal(rows[2].detail,null);
  assert.equal(previewDailyDeficits([day],new Date(base+400*m)).rows[0].detail,null);
});
