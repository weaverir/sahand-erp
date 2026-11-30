import assert from "node:assert/strict";
import test from "node:test";
import { buildMonthlyReconciliationReview } from "../modules/attendance/monthly-reconciliation-review";
type Input = Parameters<typeof buildMonthlyReconciliationReview>[0];
const at=(d:string,t:string)=>new Date(`${d}T${t}+03:30`);
const th="2026-11-26",fr="2026-11-27",sa="2026-11-28";
const interval=(a:Date,b:Date)=>({startAt:a.toISOString(),endAt:b.toISOString()});
const base:Input={periodStartsAt:at(fr,"00:00:00"),periodEndsAt:at(sa,"00:00:00"),asOf:at(sa,"01:00:00"),records:[],leaves:[],deficits:[],scheduled:[],ordinary:[],unscheduled:[],special:[]};
test("review detects pending correction and paid presence overlapping leave on actual civil date, not origin",()=>{
 const result=buildMonthlyReconciliationReview({...base,records:[{recordId:"r",workDate:th,relevant:true,pendingCorrection:true,presence:[interval(at(th,"22:00:00"),at(fr,"06:00:00"))]}],leaves:[{startAt:at(fr,"02:00:00"),endAt:at(fr,"03:00:00"),returnNeedsReview:false}]});
 assert.deepEqual(result.issues.map(r=>[r.code,r.workDate,r.recordId,r.civilDate]),[["PENDING_CORRECTION",th,"r",null],["LEAVE_PRESENCE_CONFLICT",th,"r",fr]]);
 assert.equal(result.reviewIssueCount,2);assert.equal(result.previewOnly,true);
});
test("half-open boundaries, unrelated buffered records and outside-period leave do not create issues",()=>{
 const result=buildMonthlyReconciliationReview({...base,records:[{recordId:"r",workDate:fr,relevant:true,pendingCorrection:false,presence:[interval(at(fr,"07:00:00"),at(fr,"15:00:00"))]},{recordId:"old",workDate:th,relevant:false,pendingCorrection:true,presence:[]}],leaves:[{startAt:at(fr,"15:00:00"),endAt:at(fr,"16:00:00"),returnNeedsReview:false},{startAt:at(th,"06:00:00"),endAt:at(fr,"00:00:00"),returnNeedsReview:true}]});assert.deepEqual(result.issues,[]);
});
test("overlapping approved leave and unresolved return remain visible without attendance or invented refunds",()=>{
 const l={startAt:at(fr,"07:00:00"),endAt:at(fr,"12:00:00"),returnNeedsReview:true};
 const r=buildMonthlyReconciliationReview({...base,leaves:[l,{...l,startAt:at(fr,"11:00:00"),returnNeedsReview:false},{...l,startAt:at(fr,"12:00:00"),endAt:at(fr,"13:00:00"),returnNeedsReview:false}]});
 assert.deepEqual(r.issues.map(x=>x.code),["LEAVE_RETURN_REVIEW","OVERLAPPING_LEAVE"]);
});
test("stale decision, pending decisions, and unfinished evidence have distinct review codes",()=>{
 const result=buildMonthlyReconciliationReview({...base,ordinary:[{workDate:fr,status:"STALE",detail:null},{workDate:sa,status:"UNDECIDED",detail:null}],scheduled:[{workDate:fr,recordId:"r",status:"NOT_ELAPSED",reasons:[],slices:null}],special:[{recordId:"r",workDate:fr,status:"CARRY_REVIEW",evidence:null}]});
 assert.deepEqual(new Set(result.issues.map(x=>x.code)),new Set(["STALE_OVERTIME","OVERTIME_UNDECIDED","NOT_ELAPSED","CARRY_REVIEW"]));assert.equal(result.reviewIssueCount,3);assert.equal(result.notElapsedIssueCount,1);
});
test("duplicate evidence is rejected and repeated conflict labels are not counted as separate durations",()=>{
 const r={recordId:"r",workDate:fr,relevant:true,pendingCorrection:false,presence:[interval(at(fr,"07:00:00"),at(fr,"15:00:00"))]};const l={startAt:at(fr,"08:00:00"),endAt:at(fr,"09:00:00"),returnNeedsReview:false};
 assert.throws(()=>buildMonthlyReconciliationReview({...base,records:[r,r]}));const result=buildMonthlyReconciliationReview({...base,records:[r],leaves:[l,l]});assert.equal(result.issues.filter(x=>x.code==="LEAVE_PRESENCE_CONFLICT").length,1);assert.equal(result.issues.filter(x=>x.code==="OVERLAPPING_LEAVE").length,1);
});
