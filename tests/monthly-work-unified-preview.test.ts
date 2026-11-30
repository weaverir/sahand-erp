import { parseUnifiedWork } from "../modules/attendance/deficit-preview-view";
import { buildMonthlyFinalCandidate } from "../modules/attendance/monthly-final-candidate";
import { parseFinalCandidate, finalCandidateCsv } from "../modules/attendance/monthly-final-candidate-view";
import test from "node:test";
import assert from "node:assert/strict";
import { buildUnifiedMonthlyPreview, exactQuantityNight } from "../modules/attendance/monthly-work-unified-preview";
import { previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import type { ScheduledPremiumRow } from "../modules/attendance/scheduled-premium-policy";
import type { UnscheduledPremiumRow } from "../modules/attendance/unscheduled-premium-policy";
const M=60000, asOf=new Date("2026-11-30T20:30:00Z");
const i=(start:string,end:string)=>({startAt:`2026-11-29T${start}:00+03:30`,endAt:`2026-11-29T${end}:00+03:30`});
function fixture():Parameters<typeof buildUnifiedMonthlyPreview>[0] {
 const deficits=previewDailyDeficits([{workDate:"2026-11-29",required:[i("07:00","15:00")],attendance:[i("07:30","16:00")],compensationAttendance:[i("07:30","16:00")],approvedLeave:[]},{workDate:"2026-11-30",required:[],attendance:[],approvedLeave:[]}],asOf).rows;
 const scheduled:ScheduledPremiumRow[]=[{recordId:"s",workDate:"2026-11-29",status:"CALCULATED",reasons:[],slices:[{civilDate:"2026-11-29",dayKind:"REGULAR",paidPresence:510*M,inDutyPresence:450*M,outsideDutyPresence:60*M,netWork:480*M,nightNetWork:0,nightInDutyNetWork:0,nightOutsideDutyNetWork:0}]}];
 const unscheduled:UnscheduledPremiumRow[]=[{recordId:"u",workDate:"2026-11-30",status:"CALCULATED",reasons:[],slices:[{civilDate:"2026-11-30",dayKind:"REST_DAY",paidPresence:120*M+30000,inDutyPresence:0,outsideDutyPresence:120*M+30000,netWork:100*M,nightNetWork:30*M,nightInDutyNetWork:0,nightOutsideDutyNetWork:30*M,allocationStatus:"RECORDED",allocation:{date:"2026-11-30",dayKind:"REST_DAY",availableMinutes:120,regularMinutes:30,overtimeMinutes:60,rejectedMinutes:30},approvedNightNetWork:null,unallocatableRemainder:30000}]}];
 return {asOf,periodEndsAt:asOf,deficits,scheduled,unscheduled,ordinary:[{workDate:"2026-11-29",status:"RECORDED",detail:{rawOutsideDuty:60*M,compensated:30*M,pendingOrdinaryOvertime:0,approvedOrdinaryOvertime:20*M,rejectedOrdinaryOvertime:10*M,excludedOutsideDuty:0}}],special:[],review:{schemaVersion:1,previewOnly:true,asOf:asOf.toISOString(),issues:[],reviewIssueCount:0,notElapsedIssueCount:0}};
}
test("unified preview preserves same-day compensation and disjoint civil and origin metrics",()=>{
 const r=buildUnifiedMonthlyPreview(fixture());assert.equal(r.origin.required,480*M);assert.equal(r.origin.rawDeficit,30*M);assert.equal(r.origin.compensated,30*M);assert.equal(r.origin.remainingDeficit,0);assert.equal(r.ordinary.approved,20*M);assert.equal(r.ordinary.rejected,10*M);assert.equal(r.civil.REGULAR.paidPresence,510*M);assert.equal(r.civil.REST_DAY.nightNetWork,30*M);assert.equal(r.civil.REST_DAY.allocatedOvertime,60*M);assert.equal(r.civil.REST_DAY.allocationRemainder,30000);assert.equal(r.payrollIntegrated,false);
});
test("unresolved evidence is excluded and recorded decisions are not inferred from pending quantities",()=>{
 const x=fixture();x.scheduled=[{...x.scheduled[0],status:"REVIEW_REQUIRED",slices:null}];x.ordinary=[{workDate:"2026-11-29",status:"STALE",detail:null}];x.unscheduled=[{...x.unscheduled[0],slices:[{...x.unscheduled[0].slices![0],allocationStatus:"PENDING",allocation:null}]}];x.periodEndsAt=new Date(+asOf+M);
 const r=buildUnifiedMonthlyPreview(x);assert.equal(r.unresolvedRecords,1);assert.equal(r.civil.REGULAR.paidPresence,0);assert.equal(r.ordinary.approved,0);assert.equal(r.civil.REST_DAY.allocatedOvertime,0);assert.equal(r.civil.REST_DAY.allocationPending,120*M+30000);assert.equal(r.periodElapsed,false);
});
test("duplicate records, nonconserving allocation and corrupt origin deficit fail closed",()=>{
 const a=fixture();a.scheduled=[...a.scheduled,a.scheduled[0]];assert.throws(()=>buildUnifiedMonthlyPreview(a));
 const b=fixture();b.unscheduled[0].slices![0].allocation!.overtimeMinutes++;assert.throws(()=>buildUnifiedMonthlyPreview(b));
 const c=fixture();c.deficits[0].detail!.compensation.compensated++;assert.throws(()=>buildUnifiedMonthlyPreview(c));
 const d=fixture();d.scheduled[0].slices![0].civilDate="2026-12-01";assert.throws(()=>buildUnifiedMonthlyPreview(d));
});


test("final candidate keeps compensation separate from all approved overtime and flags quantity-only night",()=>{
 const summary=buildUnifiedMonthlyPreview(fixture());const c=buildMonthlyFinalCandidate(summary,[]);
 assert.equal(c.approvedOvertime,80*M);assert.equal(c.totals.specialApproved,0);assert.equal(c.totals.unclassifiedOutside,0);
 assert.ok(c.blockers.includes("QUANTITY_ONLY_NIGHT_ALLOCATION"));assert.ok(c.blockers.includes("ALLOCATION_UNRESOLVED_OR_FRACTIONAL"));
 assert.deepEqual(parseFinalCandidate(JSON.parse(JSON.stringify(c)),summary),c);
 assert.match(finalCandidateCsv(c,summary),/غیرقطعی/);assert.match(finalCandidateCsv(c,summary),/4800000/);
 assert.throws(()=>parseFinalCandidate({...c,approvedOvertime:1},summary));
});
test("unclassified surplus is not approved, invalid overlaps fail closed",()=>{
 const x=fixture();x.ordinary=[];const summary=buildUnifiedMonthlyPreview(x);const c=buildMonthlyFinalCandidate(summary,[]);
 assert.equal(c.approvedOvertime,60*M);assert.equal(c.totals.unclassifiedOutside,30*M);assert.ok(c.blockers.includes("UNCLASSIFIED_OUTSIDE"));
 const bad={...summary,ordinary:{approved:100*M,rejected:0,pending:0}};assert.throws(()=>buildMonthlyFinalCandidate(bad,[]));
});

test("CSV has an explicit employee and period scope and safely quotes hostile labels",()=>{
 const summary=buildUnifiedMonthlyPreview(fixture());const c=buildMonthlyFinalCandidate(summary,[]);
 const csv=finalCandidateCsv(c,summary,{employeeUserId:"u",periodId:"p",fullName:'=HYPERLINK("https://invalid.test")',personnelCode:"=1+1",firstDate:"2026-11-29",lastDate:"2026-11-30"});
 assert.match(csv,/"نام: =HYPERLINK\(""https:\/\/invalid.test""\)"/);assert.match(csv,/"کد: =1\+1"/);assert.match(csv,/"ID: p"/);assert.match(csv,/2026-11-29/);
 assert.ok(!csv.includes(',"=HYPERLINK'));
});

test("net night inside duty or on unrelated records does not make a daytime quantity approval ambiguous",()=>{
 const x=fixture();
 x.scheduled[0].slices![0].nightNetWork=60*M;
 x.scheduled[0].slices![0].nightInDutyNetWork=60*M;
 const s=buildUnifiedMonthlyPreview(x),c=buildMonthlyFinalCandidate(s,[]);
 assert.equal(s.quantityNightAmbiguity?.ordinary,false);
 assert.equal(c.blockers.includes("QUANTITY_ONLY_ORDINARY_NIGHT"),false);
 assert.ok(c.blockers.includes("QUANTITY_ONLY_NIGHT_ALLOCATION"));
 assert.equal(c.approvedOvertime,80*M);assert.equal(s.origin.compensated,30*M);
 assert.throws(()=>parseFinalCandidate({...c,blockers:[...c.blockers,"QUANTITY_ONLY_ORDINARY_NIGHT"]},s));
 x.scheduled[0].slices![0].nightInDutyNetWork=30*M;
 x.scheduled[0].slices![0].nightOutsideDutyNetWork=30*M;
 const mixed=buildMonthlyFinalCandidate(buildUnifiedMonthlyPreview(x),[]);
 assert.ok(mixed.blockers.includes("QUANTITY_ONLY_ORDINARY_NIGHT"));
});

test("night on a different slice never poisons a daytime zero-duty allocation; invalid night components are refused",()=>{
 const x=fixture();const a=x.unscheduled[0].slices![0];
 a.dayKind="REGULAR";a.allocation!.dayKind="REGULAR";a.nightNetWork=0;a.nightOutsideDutyNetWork=0;
 x.scheduled[0].slices![0].nightNetWork=60*M;x.scheduled[0].slices![0].nightInDutyNetWork=60*M;
 const s=buildUnifiedMonthlyPreview(x),c=buildMonthlyFinalCandidate(s,[]);
 assert.deepEqual(s.quantityNightAmbiguity,{ordinary:false,allocation:false});
 assert.equal(c.blockers.includes("QUANTITY_ONLY_NIGHT_ALLOCATION"),false);
 assert.equal(c.approvedOvertime,80*M);assert.ok(c.blockers.includes("ALLOCATION_UNRESOLVED_OR_FRACTIONAL"));
 x.scheduled[0].slices![0].nightOutsideDutyNetWork=-1;x.scheduled[0].slices![0].nightInDutyNetWork=60*M+1;
 assert.throws(()=>buildUnifiedMonthlyPreview(x));
});

test("quantity night bounds match exhaustive subset oracle and never invent interval placement",()=>{
 for(let paid=0;paid<=8;paid++)for(let night=0;night<=paid;night++)for(let selected=0;selected<=paid;selected++){
  const results=new Set<number>();
  for(let mask=0;mask<2**paid;mask++){
   let count=0,n=0;for(let i=0;i<paid;i++)if(mask&(1<<i)){count++;if(i<night)n++;}
   if(count===selected)results.add(n);
  }
  assert.equal(exactQuantityNight(paid,night,selected),results.size===1?[...results][0]:null);
 }
 for(const values of [[1,2,1],[1,1,2],[1,0,-1],[1.5,1,1],[Infinity,0,0]])assert.throws(()=>exactQuantityNight(values[0],values[1],values[2]));
});

test("full ordinary and zero-duty decisions prove exact net night without adding time or consuming compensation twice",()=>{
 const x=fixture();const s=x.scheduled[0].slices![0],a=x.unscheduled[0].slices![0];
 // All ordinary surplus is net night, including the part consumed by compensation.
 s.nightNetWork=60*M;s.nightOutsideDutyNetWork=60*M;
 // Exact full paid allocation, only part of presence is net night.
 a.paidPresence=120*M;a.outsideDutyPresence=120*M;a.unallocatableRemainder=0;
 a.allocation!.regularMinutes=0;a.allocation!.overtimeMinutes=120;a.allocation!.rejectedMinutes=0;
 const summary=buildUnifiedMonthlyPreview(x),c=buildMonthlyFinalCandidate(summary,[]);
 assert.deepEqual(summary.quantityNightExact,{ordinary:20*M,allocatedRegular:0,allocatedOvertime:30*M});
 assert.deepEqual(summary.quantityNightAmbiguity,{ordinary:false,allocation:false});
 assert.deepEqual(c.blockers,[]);assert.equal(c.approvedOvertime,140*M);assert.equal(summary.origin.compensated,30*M);
 assert.match(finalCandidateCsv(c,summary),/"شب‌کاری خالص اضافه‌کاری عادی با مقدار قطعی","1200000"/);
 assert.deepEqual(parseUnifiedWork(summary,x.review,summary.asOf).summary,summary);
 assert.throws(()=>buildMonthlyFinalCandidate({...summary,quantityNightExact:{ordinary:1000*M,allocatedRegular:0,allocatedOvertime:0}},[]));
 assert.throws(()=>parseFinalCandidate(c,{...summary,quantityNightExact:{ordinary:1000*M,allocatedRegular:0,allocatedOvertime:0}}));
 assert.throws(()=>parseUnifiedWork({...summary,quantityNightExact:{...summary.quantityNightExact,ordinary:21*M}},x.review,summary.asOf));
 assert.throws(()=>parseUnifiedWork({...summary,quantityNightExact:{...summary.quantityNightExact,ordinary:null}},x.review,summary.asOf));
});

test("mixed partial quantities stay unknown and fractional remainder is never assigned by assumption",()=>{
 const x=fixture();const s=x.scheduled[0].slices![0],a=x.unscheduled[0].slices![0];
 s.nightNetWork=60*M;s.nightOutsideDutyNetWork=60*M;
 a.allocation!.regularMinutes=0;a.allocation!.overtimeMinutes=120;a.allocation!.rejectedMinutes=0;
 const summary=buildUnifiedMonthlyPreview(x),c=buildMonthlyFinalCandidate(summary,[]);
 assert.deepEqual(summary.quantityNightExact,{ordinary:20*M,allocatedRegular:0,allocatedOvertime:null});
 assert.equal(c.blockers.includes("QUANTITY_ONLY_ORDINARY_NIGHT"),false);assert.ok(c.blockers.includes("QUANTITY_ONLY_NIGHT_ALLOCATION"));assert.ok(c.blockers.includes("ALLOCATION_UNRESOLVED_OR_FRACTIONAL"));
 assert.match(finalCandidateCsv(c,summary),/"شب‌کاری خالص اضافه‌کاری بدون شیفت با مقدار قطعی","نامشخص"/);
 // Missing evidence cannot establish exact night (or even zero).
 x.scheduled=[];assert.throws(()=>buildUnifiedMonthlyPreview(x));
});
