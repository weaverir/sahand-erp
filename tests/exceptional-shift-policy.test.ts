import test from "node:test";
import assert from "node:assert/strict";
import { parseExceptionalRequest,parseExceptionalReview,exceptionalInterval } from "../modules/attendance/exceptional-shift-policy";
import { resolveRequiredShift, type PrimaryAssignment, type WeeklySchedule } from "../modules/attendance/required-shift-policy";
import { calculateDailyWork } from "../modules/attendance/monthly-work-policy";
import { calculateScheduledLeaveMinutes } from "../modules/attendance/leave-duration-policy";
const workDate=new Date("2026-11-30T00:00:00Z"), startsAt=new Date("2026-11-30T03:30:00Z"),endsAt=new Date("2026-11-30T11:30:00Z");
const assignment:PrimaryAssignment={id:"as",organizationUnitId:"unit",isPrimary:true,assignmentType:"PRIMARY",status:"ACTIVE",startDate:new Date("2026-01-01"),endDate:null};
const weekly:WeeklySchedule={id:"weekly",version:1,weekStartDate:new Date("2026-11-28"),segments:[{workDate,startsAt,endsAt,requiredMinutes:480}]};
const e={id:"exception",employeeAssignmentId:"as",workDate,startsAt,endsAt,mandatory:true,status:"APPROVED",reviewedAt:new Date("2026-11-29T06:00:00Z"),reviewedByUserId:"hr"};
const input={date:workDate,schedules:[weekly],assignments:[assignment],shifts:[],holidays:[{isHoliday:true,isWorkingDayOverride:null}]};
test("ordinary approved weekly holiday has zero obligation; only explicit approved mandatory exception adds eight hours",()=>{
  for (const exception of [[],[{...e,status:"PENDING"}],[{...e,status:"REJECTED"}],[{...e,mandatory:false}]]){
    const r=resolveRequiredShift({...input,exceptionalShifts:exception});assert.equal(r.requiredMinutes,0);assert.equal(r.issue,null);
    assert.equal(calculateDailyWork({required:r.intervals,attendance:[],approvedLeave:[]}).uncoveredMinutes,0);
  }
  const r=resolveRequiredShift({...input,exceptionalShifts:[e]});assert.equal(r.source,"EXCEPTIONAL");assert.equal(r.requiredMinutes,480);assert.equal(calculateDailyWork({required:r.intervals,attendance:[],approvedLeave:[]}).uncoveredMinutes,480);
  assert.equal(calculateDailyWork({required:r.intervals,attendance:r.intervals,approvedLeave:[]}).uncoveredMinutes,0);
});
test("exception remains tied to exact historical assignment, date and approved holiday; invalid evidence fails closed",()=>{
  for(const row of [{...e,employeeAssignmentId:"foreign"},{...e,reviewedByUserId:null},{...e,reviewedAt:startsAt},{...e,endsAt:new Date("2026-12-01T01:00:00Z")}]) assert.equal(resolveRequiredShift({...input,exceptionalShifts:[row]}).source,"INVALID");
  assert.equal(resolveRequiredShift({...input,holidays:[],exceptionalShifts:[e]}).source,"INVALID");
  assert.equal(resolveRequiredShift({...input,exceptionalShifts:[e,{...e,id:"second"}]}).source,"INVALID");
  assert.equal(resolveRequiredShift({...input,exceptionalShifts:[{...e,workDate:new Date("2026-12-01")}]}).requiredMinutes,0);
  assert.throws(()=>exceptionalInterval({...e,reviewedAt:new Date("2026-11-29T21:00:00Z")},workDate));
});
test("strict request derives civil instants server-side; no actor, duplicate person, version or fake required minutes",()=>{
  const body={assignmentIds:["as","as2"],workDate:"2026-11-30",start:"07:00",end:"15:00",mandatory:true,title:"تولید تعطیل",reason:"ضرورت تولید"};
  const r=parseExceptionalRequest(body);assert.deepEqual(r.startsAt,startsAt);assert.deepEqual(r.endsAt,endsAt);
  for(const x of [{...body,actor:"hr"},{...body,requiredMinutes:480},{...body,assignmentIds:["as","as"]},{...body,workDate:"2026-02-30"},{...body,start:"20:00",end:"04:00"},{...body,mandatory:"true"}]) assert.throws(()=>parseExceptionalRequest(x));
  assert.deepEqual(parseExceptionalReview({id:"exception",version:1,action:"APPROVE",reason:"ضرورت تولید"}),{id:"exception",version:1,action:"APPROVE",reason:"ضرورت تولید"});
  assert.throws(()=>parseExceptionalReview({id:"exception",version:2,action:"APPROVE",reason:"ضرورت تولید"}));
});
test("mandatory holiday leave covers only approved interval; optional holiday consumes no minutes",()=>{
  const day={date:"2026-11-30",scheduleFound:true,isHoliday:true,isWorkingDayOverride:null,segments:[{startsAt,endsAt}]};
  assert.equal(calculateScheduledLeaveMinutes(startsAt,endsAt,[day]),0);
  assert.equal(calculateScheduledLeaveMinutes(startsAt,endsAt,[{...day,exceptionalRequired:true}]),480);
  assert.equal(calculateScheduledLeaveMinutes(startsAt,endsAt,[{...day,segments:[]}]),0);
});

test("cancelled plans do not create duty and only the approved replacement determines holiday minutes",()=>{
  const cancelled={...e,status:"CANCELLED"};
  const replacement={...e,id:"replacement",endsAt:new Date(+startsAt+4*3600000)};
  const before=resolveRequiredShift({...input,exceptionalShifts:[e]});
  assert.equal(before.requiredMinutes,480);
  const after=resolveRequiredShift({...input,exceptionalShifts:[cancelled]});
  assert.equal(after.requiredMinutes,0);assert.equal(after.issue,null);
  const amended=resolveRequiredShift({...input,exceptionalShifts:[cancelled,replacement]});
  assert.equal(amended.requiredMinutes,240);assert.equal(amended.sourceId,"replacement");
  assert.equal(calculateDailyWork({required:amended.intervals,attendance:[],approvedLeave:[]}).uncoveredMinutes,240);
  assert.equal(resolveRequiredShift({...input,exceptionalShifts:[cancelled,{...replacement,mandatory:false}]}).requiredMinutes,0);
});
