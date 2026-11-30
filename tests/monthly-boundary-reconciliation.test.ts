import test from "node:test";
import assert from "node:assert/strict";
import { reconcileMonthlyBoundary } from "../modules/attendance/monthly-boundary-reconciliation";
import { classifyScheduledPremiumPresence } from "../modules/attendance/scheduled-premium-policy";
import { previewDailyDeficits } from "../modules/attendance/daily-deficit-policy";
import { buildUnifiedMonthlyPreview } from "../modules/attendance/monthly-work-unified-preview";
import { buildMonthlyFinalCandidate } from "../modules/attendance/monthly-final-candidate";
import { parseFinalCandidate } from "../modules/attendance/monthly-final-candidate-view";
const M=60000;
const period={startsAt:new Date("2026-11-29T00:00:00+03:30"),endsAt:new Date("2026-11-30T00:00:00+03:30")};
const asOf=new Date("2026-12-01T00:00:00+03:30");
const iv=(a:string,b:string)=>({startAt:a+"+03:30",endAt:b+"+03:30"});
const incoming=iv("2026-11-28T22:00:00","2026-11-29T06:00:00");
const outgoing=iv("2026-11-29T22:00:00","2026-11-30T06:00:00");
function fixture(inward=true,outward=true,extra=false){
 const evidence=new Map([...(inward?[["in",{paidPresence:[incoming],required:[incoming]}] as const]:[]),...(outward?[["out",{paidPresence:[extra?iv("2026-11-29T22:00:00","2026-11-30T06:30:00"):outgoing],required:[outgoing]}] as const]:[])]);
 const scheduled=[...evidence].map(([recordId,e])=>({recordId,workDate:recordId==="in"?"2026-11-28":"2026-11-29",status:"CALCULATED" as const,reasons:[],slices:classifyScheduledPremiumPresence({...e,netWork:e.paidPresence,periodStartsAt:period.startsAt,periodEndsAt:period.endsAt,classify:()=>"REGULAR"})}));
 const deficits=previewDailyDeficits([{workDate:"2026-11-29",required:outward?[outgoing]:[],attendance:outward?[...evidence.get("out")!.paidPresence]:[],approvedLeave:[]}],asOf).rows;
 return {...period,dates:new Set(["2026-11-29"]),deficits,scheduled,evidence};
}
function candidate(x:ReturnType<typeof fixture>){
 const summary=buildUnifiedMonthlyPreview({asOf,periodEndsAt:period.endsAt,deficits:x.deficits,scheduled:x.scheduled,unscheduled:[],ordinary:[],special:[],review:{schemaVersion:1,previewOnly:true,asOf:asOf.toISOString(),issues:[],reviewIssueCount:0,notElapsedIssueCount:0}});
 return {summary,c:buildMonthlyFinalCandidate(summary,[],reconcileMonthlyBoundary(x))};
}
test("pure carry preserves origin and civil totals in both directions without double counting",()=>{
 const empty=candidate(fixture(false,false));assert.deepEqual(empty.c,buildMonthlyFinalCandidate(empty.summary,[]));
 for(const [i,o] of [[true,false],[false,true],[true,true]] as const){const x=fixture(i,o),b=reconcileMonthlyBoundary(x);assert.equal(b.verified,true);assert.equal(b.incomingDuty,i?360*M:0);assert.equal(b.outgoingDuty,o?360*M:0);assert.equal(b.originDuty,o?480*M:0);assert.equal(b.civilDuty,(i?360*M:0)+(o?120*M:0));const {summary,c}=candidate(x);assert.deepEqual(c.blockers,[]);assert.equal(c.approvedOvertime,0);assert.equal(parseFinalCandidate(c,summary).boundary?.verified,true);}
});
test("outgoing surplus beyond period is not approved even when current civil outside is zero",()=>{const {summary,c}=candidate(fixture(false,true,true));assert.equal(c.boundary?.outgoingOutside,30*M);assert.equal(c.totals.unclassifiedOutside,0);assert.ok(c.blockers.includes("CROSS_PERIOD_OUTSIDE_DUTY"));assert.equal(c.approvedOvertime,0);assert.throws(()=>parseFinalCandidate({...c,blockers:[]},summary));});
test("equal aggregate carry cannot hide a mismatched origin or altered civil slice",()=>{const x=fixture();x.deficits[0].detail!.milliseconds.inShiftPresence+=M;assert.equal(reconcileMonthlyBoundary(x).verified,false);const y=fixture();y.scheduled[0].slices[0].inDutyPresence--;assert.equal(reconcileMonthlyBoundary(y).verified,false);const z=fixture();z.scheduled[0].workDate="2026-11-30";assert.equal(reconcileMonthlyBoundary(z).verified,false);});
