import assert from "node:assert/strict";
import test from "node:test";
import { previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { buildScheduledOvertimeRow } from "../modules/attendance/scheduled-overtime-policy";
import { classifyScheduledPremiumPresence, type ScheduledPremiumRow } from "../modules/attendance/scheduled-premium-policy";
import { reconcileScheduledPremium, type StoredOvertimeDecision } from "../modules/attendance/scheduled-premium-reconciliation";
const m=60000, workDate="2026-11-29", start=Date.parse(`${workDate}T07:00:00+03:30`);
const i=(a:number,b:number)=>({startAt:new Date(start+a*m).toISOString(),endAt:new Date(start+b*m).toISOString()});
const periodStartsAt=new Date(`${workDate}T00:00:00+03:30`),periodEndsAt=new Date("2026-11-30T00:00:00+03:30");
function fixture(extra=90,late=30) {
 const scope={periodId:"p",employeeUserId:"u",workDate};
 const day={workDate,required:[i(0,480)],attendance:[i(late,480+extra)],approvedLeave:[],compensationAttendance:[i(late,480+extra)]};
 const deficits=previewDailyDeficits([day],periodEndsAt).rows;
 const candidate=buildScheduledOvertimeRow({scope,day,row:deficits[0],source:{source:"WEEKLY",sourceId:"w",version:1},records:[{id:"r",employeeAssignmentId:"a",status:"APPROVED"}],periodStartsAt,periodEndsAt});
 const slices=classifyScheduledPremiumPresence({paidPresence:day.attendance,netWork:day.attendance,required:day.required,periodStartsAt,periodEndsAt,classify:()=>"REGULAR"});
 const premiumRows:ScheduledPremiumRow[]=[{recordId:"r",workDate,status:"CALCULATED",reasons:[],slices}];
 return {...scope,periodDates:new Set([workDate]),deficits,candidates:[candidate],premiumRows,decisions:[] as StoredOvertimeDecision[]};
}
function saved(f=fixture(),approvedMinutes=20):StoredOvertimeDecision {
 const e=f.candidates[0].evidence; if(!e)throw Error("Missing test evidence");
 const rejectedMilliseconds=e.candidateMilliseconds-approvedMinutes*m;
 return {periodId:f.periodId,employeeUserId:f.employeeUserId,workDate:new Date(`${workDate}T00:00:00Z`),schemaVersion:1,evidenceKey:e.evidenceKey,candidateMilliseconds:e.candidateMilliseconds,compensatedMilliseconds:e.compensatedMilliseconds,excludedMilliseconds:e.excludedMilliseconds,approvedMinutes,rejectedMilliseconds,status:approvedMinutes===0?"REJECTED":rejectedMilliseconds===0?"APPROVED":"PARTIALLY_APPROVED",reviewerUserId:"hr",reason:"Reviewed actual work",decidedAt:periodEndsAt,periodRevision:1};
}
const read=(f=fixture())=>reconcileScheduledPremium(f).rows[0];
test("raw outside presence is conserved; compensation is never approved overtime",()=>{
 const f=fixture();const r=read(f);assert.equal(r.status,"UNDECIDED");assert.deepEqual(r.detail,{rawOutsideDuty:90*m,compensated:30*m,pendingOrdinaryOvertime:60*m,approvedOrdinaryOvertime:0,rejectedOrdinaryOvertime:0,excludedOutsideDuty:0});
 for(const approved of [0,20,60]) {const x=read({...f,decisions:[saved(f,approved)]});assert.equal(x.status,"RECORDED");assert.equal(x.detail?.approvedOrdinaryOvertime,approved*m);assert.equal(x.detail?.rejectedOrdinaryOvertime,(60-approved)*m);assert.equal(x.detail?.pendingOrdinaryOvertime,0);assert.equal(x.detail?.compensated,30*m);}
});
test("fractional minutes remain rejected remainder, never rounded up",()=>{
 const f=fixture(90.5);const x=read({...f,decisions:[saved(f,60)]});assert.equal(x.status,"RECORDED");assert.equal(x.detail?.rejectedOrdinaryOvertime,30000);
});
test("stale, corrupt, self-reviewed or wrong-period decision never transfers",()=>{
 const f=fixture();const decision=saved(f);
 for(const change of [{evidenceKey:"b".repeat(64)},{approvedMinutes:100},{rejectedMilliseconds:0},{status:"APPROVED"},{periodId:"other"},{reviewerUserId:"u"},{schemaVersion:2}]) {const r=read({...f,decisions:[{...decision,...change}]});assert.equal(r.status,"STALE");assert.equal(r.detail,null);}
 const changed=fixture(90,20);assert.equal(read({...changed,decisions:[decision]}).status,"STALE");
});
test("missing and unfinished evidence never becomes approved or zero",()=>{
 const f=fixture();assert.equal(read({...f,premiumRows:[]}).status,"REVIEW_REQUIRED");
 assert.equal(read({...f,premiumRows:[],decisions:[saved(f)]}).status,"STALE");
 assert.equal(read({...f,premiumRows:[{...f.premiumRows[0],status:"NOT_ELAPSED",slices:null}]}).status,"NOT_ELAPSED");
 assert.equal(read({...f,premiumRows:[{...f.premiumRows[0],status:"REVIEW_REQUIRED",slices:null}],decisions:[saved(f)]}).detail,null);
});
test("excluded premium and previous-origin outside presence are not ordinary awards",()=>{
 const f=fixture(), base=f.premiumRows[0], slice=base.slices![0];
 const previous={...base,workDate:"2026-11-28"};
 const row=read({...f,premiumRows:[previous],candidates:[]});assert.equal(row.status,"OUTSIDE_ORIGIN_PERIOD");assert.equal(row.detail?.excludedOutsideDuty,90*m);assert.equal(row.detail?.approvedOrdinaryOvertime,0);
 const special={...base,slices:[{...slice,dayKind:"FRIDAY" as const}]};assert.equal(read({...f,premiumRows:[special]}).status,"REVIEW_REQUIRED");
 const fully=fixture(30);assert.equal(read(fully).status,"NO_CANDIDATE");assert.equal(read(fully).detail?.compensated,30*m);
});
test("duplicate records or decisions and foreign employee scope rejected",()=>{
 const f=fixture();assert.throws(()=>read({...f,premiumRows:[...f.premiumRows,...f.premiumRows]}));assert.throws(()=>read({...f,decisions:[saved(f),saved(f)]}));assert.throws(()=>read({...f,decisions:[{...saved(f),employeeUserId:"other"}]}));
});

test("only the latest linked same-scope ordinary decision is reconciled",()=>{
 const old=fixture(), fresh=fixture(100), prior={...saved(old),id:"old",previousDecisionId:null}, next={...saved(fresh,25),id:"new",previousDecisionId:"old",periodRevision:2};
 const row=read({...fresh,decisions:[next,prior]});assert.equal(row.status,"RECORDED");assert.equal(row.detail?.approvedOrdinaryOvertime,25*m);assert.equal(row.detail?.compensated,30*m);
 for(const patch of [{previousDecisionId:"wrong"},{periodRevision:1},{periodId:"other"},{evidenceKey:prior.evidenceKey}])assert.throws(()=>read({...fresh,decisions:[prior,{...next,...patch}]}));
});
