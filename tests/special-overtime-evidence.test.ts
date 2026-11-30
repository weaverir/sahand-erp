import assert from "node:assert/strict";
import test from "node:test";
import { buildSpecialOvertimeEvidence, validateSpecialOvertimeSelection } from "../modules/attendance/special-overtime-evidence";
import { classifyScheduledPremiumPresence, scheduledPremiumDayKind, type ScheduledPremiumRow } from "../modules/attendance/scheduled-premium-policy";
const th="2026-11-26",fr="2026-11-27",sa="2026-11-28", minute=60000;
const i=(d:string,a:string,e:string,b:string)=>({startAt:`${d}T${a}+03:30`,endAt:`${e}T${b}+03:30`});
const input={scope:{periodId:"p",employeeUserId:"u",recordId:"r",employeeAssignmentId:"a",workDate:th},source:{source:"WEEKLY",sourceId:"week",version:1},recordStatus:"COMPLETED",originInPeriod:true,hasConflict:false,
 required:[i(th,"20:00:00",fr,"02:00:00")],paidPresence:[i(th,"19:00:00",fr,"04:00:30")],netWork:[i(th,"19:00:00",fr,"02:30:00"),i(fr,"03:00:00",fr,"04:00:30")],periodStartsAt:new Date(i(th,"00:00:00",sa,"00:00:00").startAt),periodEndsAt:new Date(i(th,"00:00:00",sa,"00:00:00").endAt),classify:(d:string)=>scheduledPremiumDayKind(d,{isHoliday:d===fr,explicitRest:false,scheduleKnown:true})};
function build(overrides:Partial<typeof input>={},rowOverride?:ScheduledPremiumRow){const x={...input,...overrides}; const row:ScheduledPremiumRow=rowOverride??{recordId:"r",workDate:th,status:"CALCULATED",reasons:[],slices:classifyScheduledPremiumPresence(x)};return buildSpecialOvertimeEvidence({...x,row});}
test("special candidate excludes ordinary surplus and scheduled duty, separates paid rest and net night",()=>{
 const r=build();assert.equal(r.status,"EVIDENCE_READY");assert.equal(r.evidence!.length,1);const e=r.evidence![0];assert.equal(e.dayKind,"OFFICIAL_HOLIDAY");assert.equal(e.civilDate,fr);assert.equal(e.candidateMilliseconds,120*minute+30000);assert.equal(e.maxWholeMinutes,120);assert.deepEqual(e.eligiblePaidIntervals,[{startAt:new Date(i(fr,"02:00:00",fr,"04:00:30").startAt).toISOString(),endAt:new Date(i(fr,"02:00:00",fr,"04:00:30").endAt).toISOString()}]);assert.equal(e.eligibleNightNetIntervals.length,2);
 const selection=validateSpecialOvertimeSelection(e,e.evidenceKey,[i(fr,"02:15:00",fr,"03:15:00")]);assert.equal(selection.selectedMilliseconds,60*minute);assert.equal(selection.selectedNetMilliseconds,30*minute);assert.equal(selection.selectedNightNetMilliseconds,30*minute);assert.equal(selection.unselectedMilliseconds,60*minute+30000);
});
test("reject invented intervals, overlap, duty, ordinary surplus and stale tokens",()=>{
 const e=build().evidence![0];for(const selection of [[i(fr,"01:59:00",fr,"02:15:00")],[i(th,"19:00:00",th,"20:00:00")],[i(fr,"04:00:00",fr,"04:01:00")],[i(fr,"02:00:00",fr,"03:00:00"),i(fr,"02:30:00",fr,"03:30:00")]])assert.throws(()=>validateSpecialOvertimeSelection(e,e.evidenceKey,selection));
 assert.throws(()=>validateSpecialOvertimeSelection(e,"a".repeat(64),[]));assert.equal(validateSpecialOvertimeSelection(e,e.evidenceKey,[]).selectedMilliseconds,0);
});
test("same quantity changed night break, weekly version, assignment or calendar changes evidence key",()=>{
 const e=build().evidence![0];const shifted=build({netWork:[i(th,"19:00:00",fr,"02:45:00"),i(fr,"03:15:00",fr,"04:00:30")] }).evidence![0];assert.equal(shifted.candidateMilliseconds,e.candidateMilliseconds);assert.notEqual(shifted.evidenceKey,e.evidenceKey);
 assert.notEqual(build({source:{...input.source,version:2}}).evidence![0].evidenceKey,e.evidenceKey);assert.notEqual(build({scope:{...input.scope,employeeAssignmentId:"b"}}).evidence![0].evidenceKey,e.evidenceKey);
 const friday=build({classify:d=>scheduledPremiumDayKind(d,{isHoliday:false,explicitRest:false,scheduleKnown:true})}).evidence![0];assert.equal(friday.dayKind,"FRIDAY");assert.notEqual(friday.evidenceKey,e.evidenceKey);
});
test("no special candidate, prior origin, conflict, pending and inconsistent summaries fail closed",()=>{
 const no=build({paidPresence:input.required,netWork:input.required});assert.equal(no.status,"NO_CANDIDATE");assert.deepEqual(no.evidence,[]);assert.equal(build({originInPeriod:false}).status,"CARRY_REVIEW");assert.equal(build({hasConflict:true}).evidence,null);assert.equal(build({recordStatus:"PENDING_REVIEW"}).status,"REVIEW_REQUIRED");
 const slices=classifyScheduledPremiumPresence(input);slices[1].outsideDutyPresence++;assert.equal(build({}, {recordId:"r",workDate:th,status:"CALCULATED",reasons:[],slices}).evidence,null);
 assert.equal(build({periodEndsAt:new Date(`${fr}T03:00:00+03:30`)}).status,"REVIEW_REQUIRED");
});

test("special zero capacity uses the exact existing civil slice and only historical dates",()=>{
 const x={...input,paidPresence:input.required,netWork:input.required,historicalCivilDates:new Set([fr])};
 const row:ScheduledPremiumRow={recordId:"r",workDate:th,status:"CALCULATED",reasons:[],slices:classifyScheduledPremiumPresence(x)};
 const zero=buildSpecialOvertimeEvidence({...x,row});assert.equal(zero.status,"EVIDENCE_READY");const e=zero.evidence![0];assert.equal(e.candidateMilliseconds,0);assert.equal(e.civilDate,fr);assert.deepEqual(e.eligiblePaidIntervals,[]);assert.deepEqual(e.eligibleNetIntervals,[]);assert.deepEqual(e.eligibleNightNetIntervals,[]);assert.equal(validateSpecialOvertimeSelection(e,e.evidenceKey,[]).selectedMilliseconds,0);assert.throws(()=>validateSpecialOvertimeSelection(e,e.evidenceKey,input.required));
 assert.notEqual(e.evidenceKey,build().evidence![0].evidenceKey);assert.equal(buildSpecialOvertimeEvidence({...x,row,hasConflict:true}).status,"REVIEW_REQUIRED");assert.equal(buildSpecialOvertimeEvidence({...x,row,originInPeriod:false}).status,"NO_CANDIDATE");
});
