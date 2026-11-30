/** Phase 33F2A: pure daily target evidence evaluator. No persistence, ranking or payroll. */
import { calculateAttendance, type AttendancePunch } from "../attendance/attendance-calculator.ts";
import { plannedTargetBasis } from "./daily-target-policy.ts";
import { evaluatePerformance, type Observation, type Interval } from "./operator-performance-policy.ts";
import { parseQuantity, printQuantity, unit, ID } from "./execution-policy.ts";

import type { UpstreamResolution } from "./upstream-impact-policy.ts";

type Window = { startsAt: Date; endsAt: Date };
type Identity = Window & { assignmentId: string; operatorUserId: string; machineId: string; routingStepId: string; sessionId: string; workShiftId: string; workDate: string; outputUnit: string };
type Segment = Window & { id: string; scheduleId: string; requiredMinutes: number };
type Attendance = { operatorUserId: string; workDate: string; status: string; approvedByUserId: string | null; approvedAt: Date | null; requiredMinutes: number; workedMinutes: number; breakMinutes: number; firstCheckInAt: Date | null; lastCheckOutAt: Date | null; events: AttendancePunch[]; adjustments: {status:string}[] };
type Scrap = { id:string; sourceType:string; sourceId:string; handoffId:string; quantity:string; unit:string; status:string; cause:string; reportedByUserId:string; reviewedByUserId:string|null; reviewedAt:Date|null; revision:number };
type Output = Observation & { assignmentId:string; upstreamResolution?:UpstreamResolution|null; scrapCases:Scrap[]; upstream: {id:string; kitId:string; sequence:number; status:string; rejected:string|null; outputUnit:string}[] };
type Downtime = Observation["downtimes"][number] & {id?:string};
export type DailyPerformanceEvidence = {
  target: Identity & {id:string; revision:number; quantity:string; plannedMinutes:number; segments:unknown; createdAt:Date; createdByUserId:string};
  assignment: Identity & {allocationMode:string};
  approvedSegments: Segment[];
  attendance: Attendance[];
  outputs: Output[];
  otherAssignments: (Window & {assignmentId:string; operatorUserId:string})[];
  intervals: (Interval & {operatorId:string})[];
  downtimes: Downtime[];
};
type Span = [number,number];
const zero=BigInt(0), scale=BigInt(10000), minute=60000;
const ms=(d:Date|null)=>d instanceof Date?d.getTime():NaN;
const valid=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&a<b;
const overlap=(a:Span,b:Span)=>a[0]<b[1]&&b[0]<a[1];
function merge(spans:Span[]):Span[]{const out:Span[]=[];for(const [a,b] of spans.slice().sort((x,y)=>x[0]-y[0])){const last=out[out.length-1];if(last&&a<=last[1])last[1]=Math.max(last[1],b);else out.push([a,b]);}return out;}
function intersect(a:Span[],b:Span[]):Span[]{return merge(a.flatMap(x=>b.map(y=>[Math.max(x[0],y[0]),Math.min(x[1],y[1])] as Span).filter(z=>z[0]<z[1])));}
const duration=(spans:Span[])=>spans.reduce((s,[a,b])=>s+b-a,0);
const pct=(a:bigint,b:bigint)=>{if(b<=zero)return null;const v=(a*scale+b/BigInt(2))/b;return `${v/BigInt(100)}.${String(v%BigInt(100)).padStart(2,"0")}`;};
const mins=(n:number)=>(n/minute).toFixed(2);
const unique=(values:string[])=>new Set(values).size===values.length;
const externalReasons=new Set(["MACHINE_FAILURE","POWER_OUTAGE","PLANNED_MAINTENANCE","MATERIAL_SHORTAGE"]);
const neutralCauses=new Set(["MACHINE_FAILURE","RAW_MATERIAL_DEFECT","POWER_OUTAGE"]);
const identityKeys=["assignmentId","operatorUserId","machineId","routingStepId","sessionId","workShiftId","workDate","outputUnit"] as const;
function sameSegments(a:unknown,b:ReturnType<typeof plannedTargetBasis>["segments"]){
  if(!Array.isArray(a)||a.length!==b.length)return false;
  return b.every((s,i)=>{const v:unknown=a[i];if(!v||typeof v!=="object")return false;const row=v as Record<string,unknown>;return Object.keys(row).length===Object.keys(s).length&&Object.entries(s).every(([k,x])=>row[k]===x);});
}
function actualSpans(a:Attendance,now:number):{net:Span[];paid:Span[]}|null{
  if(a.status!=="APPROVED"||!a.approvedByUserId||a.approvedByUserId===a.operatorUserId||!Number.isFinite(ms(a.approvedAt))||ms(a.approvedAt)>now||ms(a.approvedAt)<ms(a.lastCheckOutAt)||a.adjustments.some(x=>!["APPROVED","REJECTED","CANCELLED"].includes(x.status))||a.events.length>200||!a.events.length)return null;
  const sorted=a.events.map(e=>({type:e.type,t:new Date(e.occurredAt).getTime()})).sort((x,y)=>x.t-y.t);
  if(sorted.some((e,i)=>!Number.isFinite(e.t)||e.t>now||(i>0&&e.t<=sorted[i-1].t)))return null;
  const calc=calculateAttendance({punches:a.events,requiredMinutes:a.requiredMinutes});
  if(!calc.isComplete||calc.requiresReview||calc.workedMinutes!==a.workedMinutes||calc.breakMinutes!==a.breakMinutes||ms(calc.firstCheckInAt)!==ms(a.firstCheckInAt)||ms(calc.lastCheckOutAt)!==ms(a.lastCheckOutAt))return null;
  const spans:Span[]=[];let start:number|null=null;
  for(const e of sorted){if(e.type==="CHECK_IN"||e.type==="BREAK_END")start=e.t;else if(e.type==="CHECK_OUT"||e.type==="BREAK_START"){if(start===null)return null;spans.push([start,e.t]);start=null;}else return null;}
  return start===null?{net:spans,paid:calc.presenceIntervals.map(x=>[Date.parse(x.startAt),Date.parse(x.endAt)])}:null;
}
/** Caller must supply a complete, same-transaction evidence snapshot, not request-body claims. */
export function evaluateDailyTarget(e:DailyPerformanceEvidence,now=new Date()){
  const t=e.target,a=e.assignment,at=ms(now),start=ms(t.startsAt),end=ms(t.endsAt);
  const base={targetId:t.id,assignmentId:t.assignmentId,revision:t.revision,outputUnit:t.outputUnit};
  const blocked=(reason:string)=>({...base,status:"REVIEW_REQUIRED" as const,reason,plannedMinutes:null,paidPresenceMinutes:null,restMinutes:null,presentMinutes:null,excludedMinutes:null,effectiveMinutes:null,adjustedTarget:null,good:null,operatorScrap:null,externalScrap:null,attainment:null,operatorScrapShare:null});
  try{
    if(!valid(start,end)||!Number.isFinite(at)||end>at)return blocked("SHIFT_NOT_FINISHED");
    if(!identityKeys.every(k=>typeof t[k]==="string"&&t[k]===a[k])||identityKeys.slice(0,6).some(k=>!ID.test(t[k]))||ms(a.startsAt)!==start||ms(a.endsAt)!==end||!['MANUAL','SUGGESTED','AUTO'].includes(a.allocationMode)||!Number.isSafeInteger(t.revision)||t.revision<1||!t.createdByUserId||t.createdByUserId===t.operatorUserId||!Number.isFinite(ms(t.createdAt))||ms(t.createdAt)>=start)return blocked("TARGET_MISMATCH");
    const u=unit(t.outputUnit),target=parseQuantity(t.quantity,u);
    if(e.approvedSegments.length>100||e.attendance.length>10||e.outputs.length>300||e.intervals.length>3000||e.downtimes.length>100||e.otherAssignments.length>500)return blocked("EVIDENCE_LIMIT");
    const basis=plannedTargetBasis(t,e.approvedSegments);
    if(t.plannedMinutes!==basis.minutes||!sameSegments(t.segments,basis.segments))return blocked("HR_SCHEDULE_CHANGED");
    // HR can specify fewer required minutes than a segment's elapsed time without stating where the break occurs. Never guess its position.
    if(basis.segments.some(s=>s.plannedMinutes!==(Date.parse(s.endsAt)-Date.parse(s.startsAt))/minute))return blocked("HR_BREAK_LOCATION_UNKNOWN");
    const planned:Span[]=basis.segments.map(s=>[Date.parse(s.startsAt),Date.parse(s.endsAt)]);
    if(!unique(e.otherAssignments.map(x=>x.assignmentId))||e.otherAssignments.some(x=>x.operatorUserId!==t.operatorUserId||!valid(ms(x.startsAt),ms(x.endsAt))||(x.assignmentId!==t.assignmentId&&overlap([start,end],[ms(x.startsAt),ms(x.endsAt)]))))return blocked("ASSIGNMENT_OVERLAP");
    if(e.attendance.length!==1||e.attendance[0].operatorUserId!==t.operatorUserId||e.attendance[0].workDate!==t.workDate)return blocked("ATTENDANCE_UNRESOLVED");
    const actual=actualSpans(e.attendance[0],at);if(!actual)return blocked("ATTENDANCE_UNRESOLVED");
    const present=intersect(actual.net,planned),presentMs=duration(present);
    const paidMs=duration(intersect(actual.paid,planned)),restMs=paidMs-presentMs;
    if(restMs<0||paidMs>basis.minutes*minute)return blocked("ATTENDANCE_UNRESOLVED");
    if(presentMs<=0)return blocked("NO_PRESENCE");
    const down:Span[]=[];
    for(const d of e.downtimes){const lo=new Date(d.startsAt).getTime(),hi=new Date(d.endsAt).getTime();if(!valid(lo,hi))return blocked("DOWNTIME_UNRESOLVED");if(!present.some(s=>overlap(s,[lo,hi])))continue;if(d.status==="REPORTED"||!["CONFIRMED","REJECTED"].includes(d.status)||!d.decidedByUserId||d.decidedByUserId===d.reportedByUserId||!Number.isFinite(ms(d.decidedAt))||ms(d.decidedAt)<hi||ms(d.decidedAt)>at)return blocked("DOWNTIME_UNRESOLVED");if(d.status==="CONFIRMED"&&externalReasons.has(d.reason))down.push([lo,hi]);}
    const excluded=duration(intersect(present,down)),effective=presentMs-excluded;
    if(effective<=0)return blocked("NO_ELIGIBLE_TIME");
    if(!e.outputs.length||!unique(e.outputs.map(o=>o.id))||!unique(e.intervals.map(i=>i.id)))return blocked("OUTPUT_UNRESOLVED");
    const intervals=new Map(e.intervals.map(i=>[i.id,i]));
    for(const o of e.outputs){const old=intervals.get(o.id);if(old&&(old.operatorId!==o.operatorId||old.machineId!==o.machineId||ms(old.acceptedAt)!==ms(o.acceptedAt)||ms(old.submittedAt)!==ms(o.submittedAt)))return blocked("OUTPUT_UNRESOLVED");intervals.set(o.id,{id:o.id,operatorId:o.operatorId,machineId:o.machineId,acceptedAt:o.acceptedAt,submittedAt:o.submittedAt});}
    const allIntervals=[...intervals.values()];
    if(!unique(e.outputs.map(o=>JSON.stringify([o.kitId,o.sequence]))))return blocked("OUTPUT_UNRESOLVED");
    const details=evaluatePerformance(e.outputs.map(o=>({...o,downtimes:e.downtimes})),[],allIntervals).details;
    let good=zero,ownScrap=zero,neutral=zero,upstreamRequested=zero;
    for(const [i,o] of e.outputs.entries()){
      const lo=ms(o.acceptedAt),hi=ms(o.submittedAt),v=details[i];
      if(o.assignmentId!==t.assignmentId||o.operatorId!==t.operatorUserId||o.machineId!==t.machineId||o.routingStepId!==t.routingStepId||o.outputUnit!==u||ms(o.sessionStart)!==start||ms(o.sessionEnd)!==end||ms(o.verifiedAt)>at||v.reason!=="NO_STANDARD"||!o.materialSigned||!valid(lo,hi)||!present.some(s=>s[0]<=lo&&s[1]>=hi))return blocked("OUTPUT_UNRESOLVED");
      if(allIntervals.some(x=>x.id!==o.id&&x.operatorId===o.operatorId&&Number.isFinite(ms(x.acceptedAt))&&ms(x.acceptedAt)<hi&&(x.submittedAt===null||!Number.isFinite(ms(x.submittedAt))||ms(x.submittedAt)>lo)))return blocked("OPERATOR_OVERLAP");
      // Prior rejects require a current two-person evidence review; never treat them as this station's own scrap.
      if(!Number.isSafeInteger(o.sequence)||o.sequence<1||o.sequence>100||o.upstream.length!==o.sequence-1||!unique(o.upstream.map(p=>p.id))||!unique(o.upstream.map(p=>String(p.sequence)))||o.upstream.some(p=>p.kitId!==o.kitId||p.sequence<1||p.sequence>=o.sequence||!Number.isSafeInteger(p.sequence)||p.status!=="VERIFIED"))return blocked("UPSTREAM_REVIEW_REQUIRED");
      const losses=o.upstream.filter(p=>parseQuantity(p.rejected,unit(p.outputUnit),false)>zero);
      const resolution=o.upstreamResolution;
      if(losses.length){
        if(!resolution||resolution.handoffId!==o.id||resolution.assignmentId!==t.assignmentId||resolution.targetId!==t.id||resolution.sources.length!==losses.length||!unique(resolution.sources.map(p=>p.id))||losses.some(p=>!resolution.sources.some(r=>r.id===p.id&&r.sequence===p.sequence&&r.outputUnit===p.outputUnit&&parseQuantity(r.rejected,unit(r.outputUnit))===parseQuantity(p.rejected,unit(p.outputUnit)))))return blocked("UPSTREAM_REVIEW_REQUIRED");
        const q=parseQuantity(resolution.quantity,"PIECE",false);
        if(resolution.mode==="COUNT_LOSS"){
          if(u!=="PIECE"||q<=zero||resolution.downtimeId!==null||losses.some(p=>p.outputUnit!=="PIECE")||q>losses.reduce((sum,p)=>sum+parseQuantity(p.rejected,"PIECE"),zero))return blocked("UPSTREAM_REVIEW_REQUIRED");
          // Without an incident allocation, a shortage time credit and quantity credit may be the same loss.
          if(e.downtimes.some(d=>d.status==="CONFIRMED"&&d.reason==="MATERIAL_SHORTAGE"&&present.some(s=>overlap(s,[+d.startsAt,+d.endsAt]))))return blocked("EXTERNAL_LOSS_REVIEW_REQUIRED");
          upstreamRequested+=q;
        }else if(resolution.mode==="TIME_COVERED"){
          const d=e.downtimes.find(d=>d.id===resolution.downtimeId&&d.status==="CONFIRMED"&&d.reason==="MATERIAL_SHORTAGE");
          if(q!==zero||!resolution.downtimeId||!d||!present.some(s=>overlap(s,[+d.startsAt,+d.endsAt])))return blocked("UPSTREAM_REVIEW_REQUIRED");
        }else if(resolution.mode!=="NO_LOSS"||q!==zero||resolution.downtimeId!==null)return blocked("UPSTREAM_REVIEW_REQUIRED");
      }else if(resolution)return blocked("UPSTREAM_REVIEW_REQUIRED");
      const g=parseQuantity(o.good,u),r=parseQuantity(o.rejected,u,false);good+=g;
      if(o.scrapCases.length>100)return blocked("EVIDENCE_LIMIT");
      const cases=o.scrapCases.filter(c=>c.sourceType==="OUTPUT");
      if(cases.some(c=>c.sourceId!==o.id||c.handoffId!==o.id||!Number.isSafeInteger(c.revision)||c.revision<1)||!unique(cases.map(c=>String(c.revision))))return blocked("SCRAP_UNRESOLVED");
      if(r===zero){if(cases.length)return blocked("SCRAP_UNRESOLVED");continue;}
      const latest=cases.slice().sort((x,y)=>y.revision-x.revision)[0];
      if(!latest||latest.status!=="CONFIRMED"||cases.some(c=>c!==latest&&c.status!=="REJECTED")||latest.unit!==u||parseQuantity(latest.quantity,u)!==r||!latest.reviewedByUserId||latest.reviewedByUserId===o.operatorId||latest.reviewedByUserId===latest.reportedByUserId||!Number.isFinite(ms(latest.reviewedAt))||ms(latest.reviewedAt)<ms(o.verifiedAt)||ms(latest.reviewedAt)>at)return blocked("SCRAP_UNRESOLVED");
      if(latest.cause==="OPERATOR_ERROR")ownScrap+=r;else if(neutralCauses.has(latest.cause)){
        // Without a causal allocation, a quantity credit and a time credit during the same output could compensate the same incident twice.
        if(down.some(span=>overlap(span,[lo,hi])))return blocked("EXTERNAL_LOSS_REVIEW_REQUIRED");
        neutral+=r;
      }else return blocked("SCRAP_UNRESOLVED");
    }
    const denominator=BigInt(t.plannedMinutes*minute),adjustedNumerator=target*BigInt(effective);
    const rounded=(adjustedNumerator+denominator/BigInt(2))/denominator;
    // Count compensation is capped by unmet capacity INCLUDING own scrap, so it cannot erase own errors or manufacture good units.
    if(upstreamRequested>zero&&neutral>zero)return blocked("EXTERNAL_LOSS_REVIEW_REQUIRED");
    const remaining=adjustedNumerator-(good+ownScrap+neutral)*denominator;
    const cap=remaining>zero?(remaining/(denominator*scale))*scale:zero;
    const upstreamCredit=upstreamRequested<cap?upstreamRequested:cap;
    // No fabricated good quantity: independently confirmed external rejects are shown as a separate neutral credit.
    return {...base,status:"CALCULATED" as const,reason:null,plannedMinutes:t.plannedMinutes,paidPresenceMinutes:mins(paidMs),restMinutes:mins(restMs),attendanceMilliseconds:{paid:paidMs,rest:restMs},presentMinutes:mins(presentMs),excludedMinutes:mins(excluded),effectiveMinutes:mins(effective),exactMilliseconds:{present:presentMs,excluded,effective},adjustedTarget:printQuantity(rounded),good:printQuantity(good),operatorScrap:printQuantity(ownScrap),externalScrap:printQuantity(neutral),upstreamCredit:printQuantity(upstreamCredit),attainment:pct((good+neutral+upstreamCredit)*denominator,adjustedNumerator),operatorScrapShare:pct(ownScrap,good+ownScrap)};
  }catch{return blocked("INVALID_EVIDENCE");}
}
