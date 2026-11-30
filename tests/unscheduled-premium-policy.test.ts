import assert from "node:assert/strict";
import test from "node:test";
import { previewUnscheduledPremium } from "../modules/attendance/unscheduled-premium-policy";
import { classifyScheduledPremiumPresence } from "../modules/attendance/scheduled-premium-policy";
import { allocationDayKind } from "../modules/attendance/work-allocation-policy";
import type { AllocationRecord } from "../modules/attendance/monthly-allocation-policy";
const m=60000, th="2026-11-26", fr="2026-11-27", sa="2026-11-28";
const at=(d:string,t:string)=>new Date(`${d}T${t}+03:30`);
const interval=(a:Date,b:Date)=>({startAt:a.toISOString(),endAt:b.toISOString()});
function fixture(){
  const punches:AllocationRecord["punches"]=[{type:"CHECK_IN",occurredAt:at(th,"21:00:30")},{type:"BREAK_START",occurredAt:at(fr,"02:00:00")},{type:"BREAK_END",occurredAt:at(fr,"02:30:00")},{type:"CHECK_OUT",occurredAt:at(fr,"07:00:30")}];
  const record:AllocationRecord={id:"r",workDate:th,status:"COMPLETED",approvedAt:null,approvedByUserId:null,workAllocation:null,punches,hasPendingCorrection:false,scheduleConsistent:true};
  return {record,employeeUserId:"u",netWork:[interval(at(th,"21:00:30"),at(fr,"02:00:00")),interval(at(fr,"02:30:00"),at(fr,"07:00:30"))],periodStartsAt:at(th,"00:00:00"),periodEndsAt:at(sa,"00:00:00"),asOf:at(sa,"00:00:00"),classify:(d:string)=>allocationDayKind(d,d===fr,false),hasConflict:false};
}
function approve(f:ReturnType<typeof fixture>){
 const approvedAt=at(fr,"08:00:00");
 f.record={...f.record,status:"APPROVED",approvedAt,approvedByUserId:"hr",workAllocation:{schemaVersion:1,evidenceKey:"a".repeat(64),approvedAt:approvedAt.toISOString(),approvedByUserId:"hr",reason:"Reviewed attendance",days:[{date:th,dayKind:"REGULAR",availableMinutes:179,regularMinutes:60,overtimeMinutes:30,rejectedMinutes:89},{date:fr,dayKind:"OFFICIAL_HOLIDAY",availableMinutes:420,regularMinutes:300,overtimeMinutes:60,rejectedMinutes:60}]}};
 return f;
}
test("zero-duty night presence is exact across midnight, excludes paid rest and never creates obligation",()=>{
 const f=fixture(), result=previewUnscheduledPremium(f);assert.equal(result.status,"CALCULATED");
 assert.deepEqual(result.slices?.map(s=>[s.dayKind,s.paidPresence,s.netWork,s.nightNetWork,s.inDutyPresence,s.unallocatableRemainder,s.allocationStatus,s.approvedNightNetWork]),[["REGULAR",179*m+30000,179*m+30000,120*m,0,30000,"PENDING",null],["OFFICIAL_HOLIDAY",420*m+30000,390*m+30000,330*m,0,30000,"PENDING",null]]);
 assert.throws(()=>classifyScheduledPremiumPresence({...f,paidPresence:f.netWork,required:[]}));
});
test("recorded allocations show only whole-minute decisions, never guessed night approval",()=>{
 const f=approve(fixture()), r=previewUnscheduledPremium(f);assert.equal(r.status,"CALCULATED");assert.equal(r.slices?.[1].allocationStatus,"RECORDED");assert.equal(r.slices?.[1].allocation?.overtimeMinutes,60);assert.equal(r.slices?.[1].approvedNightNetWork,null);assert.equal(r.slices?.[1].unallocatableRemainder,30000);
 const changed=previewUnscheduledPremium({...f,classify:d=>allocationDayKind(d,false,false)});assert.equal(changed.slices?.[1].allocationStatus,"REVIEW_REQUIRED");assert.equal(changed.slices?.[1].allocation,null);assert.equal(changed.slices?.[1].nightNetWork,330*m);
 const premature=at(fr,"06:00:00"); const badTime=previewUnscheduledPremium({...f,record:{...f.record,approvedAt:premature,workAllocation:{...(f.record.workAllocation as object),approvedAt:premature.toISOString()}}});assert.equal(badTime.slices?.[1].allocationStatus,"REVIEW_REQUIRED");
 const self=previewUnscheduledPremium({...f,employeeUserId:"hr"});assert.equal(self.slices?.[0].allocationStatus,"REVIEW_REQUIRED");
});
test("period boundary transfers only relevant civil-day allocation; partial day fails closed",()=>{
 const f=approve(fixture());const r=previewUnscheduledPremium({...f,periodStartsAt:at(fr,"00:00:00")});assert.equal(r.slices?.length,1);assert.equal(r.slices?.[0].allocation?.date,fr);assert.equal(r.slices?.[0].nightNetWork,330*m);
 assert.equal(previewUnscheduledPremium({...f,periodStartsAt:at(fr,"00:00:01")}).status,"REVIEW_REQUIRED");
});
test("incomplete, pending correction, rejected, conflicting and future attendance withheld",()=>{
 const f=fixture();for(const record of [{...f.record,punches:f.record.punches.slice(0,-1)},{...f.record,hasPendingCorrection:true},{...f.record,status:"REJECTED"},{...f.record,scheduleConsistent:false}])assert.equal(previewUnscheduledPremium({...f,record}).slices,null);
 assert.equal(previewUnscheduledPremium({...f,netWork:[]}).status,"REVIEW_REQUIRED");
 assert.equal(previewUnscheduledPremium({...f,hasConflict:true}).status,"REVIEW_REQUIRED");assert.equal(previewUnscheduledPremium({...f,asOf:at(fr,"03:00:00")}).status,"NOT_ELAPSED");
 assert.equal(previewUnscheduledPremium({...f,record:{...f.record,status:"PENDING_REVIEW"}}).slices?.[0].allocationStatus,"PENDING");
});
