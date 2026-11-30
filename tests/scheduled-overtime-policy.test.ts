import assert from "node:assert/strict";
import test from "node:test";
import { previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { buildScheduledOvertimeRow, decideScheduledOvertime } from "../modules/attendance/scheduled-overtime-policy";

const m = 60_000, start = Date.parse("2026-11-28T07:00:00+03:30");
const span = (a: number,b: number) => ({startAt:new Date(start+a*m).toISOString(),endAt:new Date(start+b*m).toISOString()});
const scope = {periodId:"p",employeeUserId:"u",workDate:"2026-11-28"};
const source = {source:"WEEKLY",sourceId:"week",version:1};
const records = [{id:"r",employeeAssignmentId:"as",status:"COMPLETED"}];
const periodStartsAt=new Date("2026-11-28T00:00:00+03:30"), periodEndsAt=new Date("2026-11-30T00:00:00+03:30");
const decidedAt = new Date(start+700*m);
function fixture(extra=60, late=30) {
  const attendance=[span(late,480+extra)];
  const day={workDate:scope.workDate,required:[span(0,480)],attendance,approvedLeave:[],compensationAttendance:attendance};
  return {scope,day, row:previewDailyDeficits([day],decidedAt).rows[0],source,records,periodStartsAt,periodEndsAt};
}
const pending = (extra=60,late=30) => {
  const row=buildScheduledOvertimeRow(fixture(extra,late));
  assert.equal(row.status,"PENDING");
  if(row.status!=="PENDING")throw Error("Expected pending");
  return row;
};
const decisionInput = () => {const current=pending();return {current,expectedEvidenceKey:current.evidence.evidenceKey,periodStatus:"OPEN" as const,reviewerUserId:"hr",action:"APPROVE" as const,approvedMinutes:30,reason:"Reviewed actual work",decidedAt};};

test("approved attendance alone does not approve overtime; capacity excludes compensation",()=>{
  const f=fixture();const row=buildScheduledOvertimeRow({...f,records:[{...records[0],status:"APPROVED"}]});
  assert.equal(row.status,"PENDING");assert.deepEqual(row.evidence && [row.evidence.compensatedMilliseconds,row.evidence.candidateMilliseconds,row.evidence.maxApprovalMinutes],[30*m,30*m,30]);
  assert.equal(buildScheduledOvertimeRow(fixture(30)).status,"NO_CANDIDATE");
});
test("full, partial and rejected decisions conserve exact remaining candidate only",()=>{
  const input=decisionInput();
  const full=decideScheduledOvertime(input);assert.equal(full.status,"APPROVED");assert.equal(full.rejectedMilliseconds,0);
  const partial=decideScheduledOvertime({...input,approvedMinutes:12});assert.equal(partial.status,"PARTIALLY_APPROVED");assert.equal(partial.rejectedMilliseconds,18*m);
  const reject=decideScheduledOvertime({...input,action:"REJECT",approvedMinutes:0});assert.equal(reject.status,"REJECTED");assert.equal(reject.rejectedMilliseconds,30*m);assert.equal(reject.reviewerUserId,"hr");
  for (const result of [full,partial,reject]) assert.equal(result.approvedMinutes*m+result.rejectedMilliseconds,input.current.evidence.candidateMilliseconds);
});
test("fractional surplus never rounds up to approved whole minutes",()=>{
  const current=pending(60.5);const input={...decisionInput(),current,expectedEvidenceKey:current.evidence.evidenceKey};
  assert.equal(current.evidence.maxApprovalMinutes,30);assert.equal(decideScheduledOvertime(input).rejectedMilliseconds,30_000);assert.throws(()=>decideScheduledOvertime({...input,approvedMinutes:31}));
  const tiny=pending(30.5);assert.equal(tiny.evidence.maxApprovalMinutes,0);assert.throws(()=>decideScheduledOvertime({...input,current:tiny,expectedEvidenceKey:tiny.evidence.evidenceKey,approvedMinutes:1}));
});
test("exact basis detects equal-duration moved punches and changed weekly version or assignment",()=>{
  const f=fixture();const first=pending().evidence.evidenceKey;
  const day={...f.day,attendance:[span(-60,450)],compensationAttendance:[span(-60,450)]};
  const changed=buildScheduledOvertimeRow({...f,day,row:previewDailyDeficits([day],decidedAt).rows[0]});
  assert.equal(changed.evidence?.candidateMilliseconds,30*m);assert.notEqual(changed.evidence?.evidenceKey,first);
  assert.notEqual(buildScheduledOvertimeRow({...f,source:{...source,version:2}}).evidence?.evidenceKey,first);
  assert.notEqual(buildScheduledOvertimeRow({...f,records:[{...records[0],employeeAssignmentId:"other"}]}).evidence?.evidenceKey,first);
  assert.notEqual(buildScheduledOvertimeRow({...f,scope:{...scope,employeeUserId:"other"}}).evidence?.evidenceKey,first);
  const duplicateDay={...f.day,attendance:[...f.day.attendance,...f.day.attendance]};assert.equal(buildScheduledOvertimeRow({...f,day:duplicateDay,row:previewDailyDeficits([duplicateDay],decidedAt).rows[0]}).evidence?.evidenceKey,first);
});
test("reject stale, repeated, closed, calculating, self and oversized decisions",()=>{
  const input=decisionInput();const prior=decideScheduledOvertime(input);
  for(const change of [{expectedEvidenceKey:"b".repeat(64)},{previousDecision:prior},{periodStatus:"CLOSED" as const},{periodStatus:"CALCULATING" as const},{reviewerUserId:"u"},{approvedMinutes:60},{approvedMinutes:1.5},{approvedMinutes:0},{reason:"no"},{action:"REJECT" as const}]) assert.throws(()=>decideScheduledOvertime({...input,...change}));
  assert.equal(decideScheduledOvertime({...input,periodStatus:"REOPENED"}).status,"APPROVED");
});
test("unresolved, no-duty, premium and missing record identity cannot form ordinary overtime evidence",()=>{
  const f=fixture();
  for(const day of [{...f.day,unresolvedReasons:["pending"]},{...f.day,required:[]},{...f.day,compensationAttendance:[]}]) {
    const row=buildScheduledOvertimeRow({...f,day,row:previewDailyDeficits([day],decidedAt).rows[0]});assert.equal(row.evidence,null);
  }
  assert.equal(buildScheduledOvertimeRow({...f,row:previewDailyDeficits([f.day],new Date(start+100*m)).rows[0]}).status,"NOT_ELAPSED");
  assert.equal(buildScheduledOvertimeRow({...f,source:{source:"EXCEPTIONAL",sourceId:"ex",version:null}}).status,"OUT_OF_SCOPE");
  for(const bad of [[],[...records,...records],[{...records[0],status:"OPEN"}]]) assert.equal(buildScheduledOvertimeRow({...f,records:bad}).status,"REVIEW_REQUIRED");
});
test("reject inconsistent compensation and out-of-period eligible presence",()=>{
  const f=fixture();const row=structuredClone(f.row);if(!row.detail)throw Error("Expected detail");row.detail.compensation.remainingCandidateOvertime++;
  assert.throws(()=>buildScheduledOvertimeRow({...f,row}),/Inconsistent/);
  assert.throws(()=>buildScheduledOvertimeRow({...f,periodEndsAt:new Date(start+480*m)}),/outside period/);
});

test("zero capacity preserves compensation and requires an explicit predecessor rejection",()=>{
 const f=fixture(30), current=buildScheduledOvertimeRow({...f,hasDecisionHistory:true});
 assert.equal(current.status,"ZERO_CAPACITY");if(current.status!=="ZERO_CAPACITY")throw Error("Missing zero basis");
 assert.equal(current.evidence.candidateMilliseconds,0);assert.equal(current.evidence.compensatedMilliseconds,30*m);
 const input={...decisionInput(),current,expectedEvidenceKey:current.evidence.evidenceKey,approvedMinutes:0,action:"REJECT" as const};
 assert.throws(()=>decideScheduledOvertime(input));const retired=decideScheduledOvertime({...input,retirePreviousDecisionId:"prior"});assert.equal(retired.status,"REJECTED");assert.equal(retired.rejectedMilliseconds,0);
 assert.throws(()=>decideScheduledOvertime({...input,retirePreviousDecisionId:"prior",action:"APPROVE",approvedMinutes:1}));
 assert.equal(buildScheduledOvertimeRow({...f,hasDecisionHistory:true,records:[]}).status,"REVIEW_REQUIRED");
 assert.equal(buildScheduledOvertimeRow({...f,hasDecisionHistory:true,source:{source:"EXCEPTIONAL",sourceId:"ex",version:null}}).status,"OUT_OF_SCOPE");
});
