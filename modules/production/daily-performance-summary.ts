/** 33F3A: aggregate complete, non-overlapping assignment results. No payroll or persistence. */
import { ID, parseQuantity, printQuantity, unit } from "./execution-policy.ts";
import type { evaluateDailyTarget } from "./daily-performance-policy.ts";

type Result = ReturnType<typeof evaluateDailyTarget>;
export type SummaryRow = {
  assignmentId:string; routingStepId:string|null; operationName:string; startsAt:Date; endsAt:Date;
  targetQuantity:string|null; result:Result|null;
};
const zero=BigInt(0), one=BigInt(1), minute=60000;
const MAX=50;
const gcd=(a:bigint,b:bigint):bigint=>{while(b!==zero){const t=a%b;a=b;b=t;}return a;};
function addFraction(a:bigint,b:bigint,c:bigint,d:bigint):[bigint,bigint]{
  const n=a*d+c*b, den=b*d, g=gcd(n,den);return [n/g,den/g];
}
function ratio(n:bigint,d:bigint){if(d<=zero)return null;const x=(n*BigInt(10000)+d/BigInt(2))/d;return `${x/BigInt(100)}.${String(x%BigInt(100)).padStart(2,"0")}`;}
const mins=(v:number)=>(v/minute).toFixed(2);
export function summarizeDailyPerformance(rows:readonly SummaryRow[]){
  const count=rows.length;
  const blocked=(reason:string,assignmentId:string|null=null)=>({status:"REVIEW_REQUIRED" as const,reason,assignmentId,count,plannedMinutes:null,paidPresenceMinutes:null,restMinutes:null,presentMinutes:null,excludedMinutes:null,effectiveMinutes:null,attainment:null,qualityGroups:[]});
  try{
    if(!count||count>MAX)return blocked("SUMMARY_LIMIT");
    const ordered=rows.slice().sort((a,b)=>+a.startsAt-+b.startsAt);
    if(new Set(ordered.map(r=>r.assignmentId)).size!==count||ordered.some((r,i)=>!ID.test(r.assignmentId)||!(r.startsAt instanceof Date)||!(r.endsAt instanceof Date)||!Number.isFinite(+r.startsAt)||!Number.isFinite(+r.endsAt)||+r.startsAt>=+r.endsAt||(i>0&&+r.startsAt<+ordered[i-1].endsAt)))return blocked("SUMMARY_OVERLAP");
    let planned=0,present=0,paid=0,rest=0,excluded=0,effective=0,earnedN=zero,earnedD=one;
    const groups=new Map<string,{routingStepId:string;operationName:string;outputUnit:string;good:bigint;own:bigint;external:bigint;upstream:bigint}>();
    for(const row of ordered){
      const r=row.result;
      if(!r)return blocked("TARGET_MISSING",row.assignmentId);
      if(r.status!=="CALCULATED")return blocked(r.reason,row.assignmentId);
      if(r.assignmentId!==row.assignmentId||!row.routingStepId||!ID.test(row.routingStepId))return blocked("SUMMARY_INVALID",row.assignmentId);
      const u=unit(r.outputUnit),target=parseQuantity(row.targetQuantity,u);
      // Aggregate exact quantities and milliseconds, not rounded percentages or rounded targets.
      const g=parseQuantity(r.good,u,false),own=parseQuantity(r.operatorScrap,u,false),external=parseQuantity(r.externalScrap,u,false);
      const upstream=parseQuantity(r.upstreamCredit??"0",u,false);
      const ms=r.exactMilliseconds;
      if(!Number.isSafeInteger(r.plannedMinutes)||r.plannedMinutes<=0||!ms||![ms.present,ms.excluded,ms.effective].every(Number.isSafeInteger)||ms.effective<=0||ms.excluded<0||ms.present-ms.excluded!==ms.effective||ms.present>r.plannedMinutes*minute||r.plannedMinutes*minute>+row.endsAt-+row.startsAt)return blocked("SUMMARY_INVALID",row.assignmentId);
      const attendance=r.attendanceMilliseconds;
      if(!attendance||![attendance.paid,attendance.rest].every(Number.isSafeInteger)||attendance.rest<0||attendance.paid!==ms.present+attendance.rest||attendance.paid>r.plannedMinutes*minute)return blocked("SUMMARY_INVALID",row.assignmentId);
      paid+=attendance.paid;rest+=attendance.rest;
      planned+=r.plannedMinutes;present+=ms.present;excluded+=ms.excluded;effective+=ms.effective;
      // Earned target-time = (good + neutral credit) * original planned time / original target.
      [earnedN,earnedD]=addFraction(earnedN,earnedD,(g+external+upstream)*BigInt(r.plannedMinutes*minute),target);
      const key=JSON.stringify([row.routingStepId,u]);
      const old=groups.get(key)??{routingStepId:row.routingStepId,operationName:row.operationName,outputUnit:u,good:zero,own:zero,external:zero,upstream:zero};
      old.good+=g;old.own+=own;old.external+=external;old.upstream+=upstream;groups.set(key,old);
    }
    return {status:"CALCULATED" as const,reason:null,assignmentId:null,count,plannedMinutes:planned,paidPresenceMinutes:mins(paid),restMinutes:mins(rest),presentMinutes:mins(present),excludedMinutes:mins(excluded),effectiveMinutes:mins(effective),attainment:ratio(earnedN,earnedD*BigInt(effective)),qualityGroups:[...groups.values()].map(g=>({routingStepId:g.routingStepId,operationName:g.operationName,outputUnit:g.outputUnit,good:printQuantity(g.good),operatorScrap:printQuantity(g.own),externalScrap:printQuantity(g.external),...(g.upstream>zero?{upstreamCredit:printQuantity(g.upstream)}:{}),operatorScrapShare:ratio(g.own,g.good+g.own)}))};
  }catch{return blocked("SUMMARY_INVALID");}
}
