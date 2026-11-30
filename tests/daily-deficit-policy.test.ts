import assert from "node:assert/strict";
import test from "node:test";
import { calculateDailyDeficit, previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { calculateAttendance, type AttendancePunch } from "../modules/attendance/attendance-calculator";
import { calculateDailyWork, type MinuteInterval } from "../modules/attendance/monthly-work-policy";
const at = (time: string, date = "2026-11-19") => new Date(`${date}T${time}+03:30`).toISOString();
const interval = (a: string, b: string): MinuteInterval => ({ startAt: at(a), endAt: at(b) });
const m = 60_000;
const duty = [interval("07:00:00", "15:00:00")];
const calculate = (attendance: MinuteInterval[], approvedLeave: MinuteInterval[] = [], required = duty) => calculateDailyDeficit({ required, attendance, approvedLeave });

test("late, early and internal gap are disjoint and leave removes only the covered deficit", () => {
  const r = calculate([interval("08:00:00", "10:00:00"), interval("11:00:00", "14:00:00")], [interval("07:00:00", "07:30:00"), interval("10:30:00", "11:00:00")]);
  assert.equal(r.milliseconds.late, 30*m); assert.equal(r.milliseconds.early, 60*m); assert.equal(r.milliseconds.internalGap, 30*m);
  assert.equal(r.milliseconds.missedSegment, 0); assert.equal(r.milliseconds.uncovered, 120*m); assert.equal(r.milliseconds.approvedLeave, 60*m);
});
test("late arrival followed by late departure is separate out-of-shift presence, never automatic compensation or overtime", () => {
  const r = calculate([interval("07:30:00", "15:30:00")]);
  assert.equal(r.milliseconds.late,30*m); assert.equal(r.milliseconds.outsideShiftPresence,30*m); assert.equal(r.legacyUncoveredMinutes,30);
});
test("split shift excludes scheduled gap and counts missed second segment once", () => {
  const required = [interval("07:00:00", "11:00:00"), interval("13:00:00", "15:00:00")];
  const r = calculate([interval("07:30:00", "12:00:00")], [interval("13:00:00", "14:00:00")], required);
  assert.equal(r.milliseconds.required,360*m); assert.equal(r.milliseconds.late,30*m); assert.equal(r.milliseconds.missedSegment,60*m); assert.equal(r.milliseconds.early,0); assert.equal(r.milliseconds.outsideShiftPresence,60*m);
});
test("paid rest inside completed session counts as presence; checkout gaps do not", () => {
  const punches: AttendancePunch[] = [["CHECK_IN","07:00:00"],["BREAK_START","09:00:00"],["BREAK_END","10:00:00"],["CHECK_OUT","11:00:00"],["CHECK_IN","12:00:00"],["CHECK_OUT","15:00:00"]].map(([type,t])=>({type:type as AttendancePunch["type"],occurredAt:at(t)}));
  const record=calculateAttendance({punches,requiredMinutes:480});
  const r=calculate(record.presenceIntervals);
  assert.equal(record.workedMinutes,360); assert.equal(r.milliseconds.inShiftPresence,420*m); assert.equal(r.milliseconds.internalGap,60*m);
});
test("full absence, full leave, outside presence, holiday zero and touching segments", () => {
  assert.equal(calculate([]).milliseconds.missedSegment,480*m);
  assert.equal(calculate([],duty).milliseconds.uncovered,0);
  assert.equal(calculate([interval("15:00:00","23:00:00")]).milliseconds.missedSegment,480*m);
  assert.equal(calculate([],[],[]).milliseconds.uncovered,0);
  const r=calculate([interval("08:00:00","14:00:00")],[],[interval("07:00:00","11:00:00"),interval("11:00:00","15:00:00")]);
  assert.equal(r.milliseconds.late,60*m); assert.equal(r.milliseconds.early,60*m); assert.equal(r.milliseconds.missedSegment,0);
});
test("overlap is not double-counted; exact millisecond coverage and legacy conservative rounding remain distinguishable", () => {
  const r=calculate([interval("07:00:00","14:00:20"),interval("07:00:00","14:00:20")],[interval("13:00:00","15:00:00"),interval("14:00:00","15:00:00")]);
  assert.equal(r.milliseconds.uncovered,0); assert.equal(r.milliseconds.leavePresenceOverlap,60*m+20000); assert.equal(r.legacyUncoveredMinutes,1); assert.equal(r.roundingOnlyMinutes,1);
});
test("overnight shift remains not elapsed until following civil day; actual deficit uses timestamps", () => {
  const required=[{startAt:at("22:00:00"),endAt:at("06:00:00","2026-11-20")}];
  const attendance=[{startAt:at("23:00:00"),endAt:at("05:00:00","2026-11-20")}];
  const day={workDate:"2026-11-19",required,attendance,approvedLeave:[]};
  assert.equal(previewDailyDeficits([day],new Date(at("00:00:00","2026-11-20"))).rows[0].detail,null);
  const row=previewDailyDeficits([day],new Date(at("06:00:00","2026-11-20"))).rows[0];
  assert.equal(row.status,"CALCULATED"); assert.equal(row.detail?.milliseconds.late,60*m); assert.equal(row.detail?.milliseconds.early,60*m);
});
test("unresolved evidence and future duty never advertise calculated absence", () => {
  const day={workDate:"2026-11-19",required:duty,attendance:[],approvedLeave:[]};
  const now=new Date(at("08:00:00"));
  assert.equal(previewDailyDeficits([day],now).rows[0].status,"NOT_ELAPSED");
  const row=previewDailyDeficits([{...day,unresolvedReasons:["pending correction"]}],new Date(at("16:00:00"))).rows[0];
  assert.equal(row.status,"REVIEW_REQUIRED"); assert.equal(row.detail,null);
  assert.equal(previewDailyDeficits([{...day,required:[]}],now).rows[0].status,"NO_OBLIGATION");
});
test("invalid, overlapping or timezone-less required intervals rejected",()=>{
  assert.throws(()=>calculate([],[],[...duty,...duty]));
  assert.throws(()=>calculate([],[],[{startAt:"2026-11-19T07:00:00",endAt:at("15:00:00")} ]));
  assert.throws(()=>calculate([interval("15:00:00","07:00:00")]));
});
test("deterministic independent minute oracle validates all four deficit buckets and conservation",()=>{
  let seed=119;
  const random=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  const base=Date.parse(at("07:00:00"));
  const span=(a:number,b:number)=>({startAt:new Date(base+a*m).toISOString(),endAt:new Date(base+b*m).toISOString()});
  const segments=[[0,120],[180,360]];
  for(let k=0;k<500;k++){
    const p=Array.from({length:5},()=>{const a=random(430)-30;return [a,a+1+random(100)];});
    const l=Array.from({length:3},()=>{const a=random(430)-30;return [a,a+1+random(80)];});
    const expected={late:0,early:0,internalGap:0,missedSegment:0,inShiftPresence:0,approvedLeave:0};
    for(const [a,b] of segments){
      const minutes=Array.from({length:b-a},(_,i)=>a+i);
      const present=minutes.filter(t=>p.some(([s,e])=>s<=t&&t<e));
      for(const t of minutes){
        if(present.includes(t))expected.inShiftPresence++;
        else if(l.some(([s,e])=>s<=t&&t<e))expected.approvedLeave++;
        else if(!present.length)expected.missedSegment++;
        else if(t<present[0])expected.late++;
        else if(t>present[present.length-1])expected.early++;
        else expected.internalGap++;
      }
    }
    const input={required:segments.map(([a,b])=>span(a,b)),attendance:p.map(([a,b])=>span(a,b)),approvedLeave:l.map(([a,b])=>span(a,b))};
    const r=calculateDailyDeficit(input);
    for(const key of Object.keys(expected) as (keyof typeof expected)[])assert.equal(r.milliseconds[key],expected[key]*m);
    assert.equal(r.legacyUncoveredMinutes,calculateDailyWork(input).uncoveredMinutes);
  }
});
test("a presence/leave conflict is withheld even when leave starts after check-in",()=>{
  const row=previewDailyDeficits([{workDate:"2026-11-19",required:duty,attendance:duty,approvedLeave:[interval("10:00:00","11:00:00")]}],new Date(at("16:00:00"))).rows[0];
  assert.equal(row.status,"REVIEW_REQUIRED"); assert.equal(row.detail,null);
});
