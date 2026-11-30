import { validateSpecialOvertimeSelection, type SpecialOvertimeEvidence, type SpecialOvertimeRow } from "./special-overtime-evidence";
import type { MinuteInterval } from "./monthly-work-policy";

export type SpecialDecision = {
  id:string; periodId:string; employeeUserId:string; recordId:string; workDate:Date; civilDate:Date;
  reviewerUserId:string; periodRevision:number; evidenceKey:string; dayKind:string; selectedIntervals:unknown;
  candidateMilliseconds:number; selectedMilliseconds:number; selectedNetMilliseconds:number; selectedNightNetMilliseconds:number;
  reason:string; decidedAt:Date;
};
export type SpecialDecisionRow = {recordId:string;workDate:string;civilDate:string;state:"UNDECIDED"|"RECORDED"|"STALE";evidence:SpecialOvertimeEvidence|null;decision:SpecialDecision|null};
const key=(recordId:string,civilDate:string)=>JSON.stringify([recordId,civilDate]);
const date=(d:Date)=>d.toISOString().slice(0,10);
const validId=(v:string)=>/^[a-zA-Z0-9_-]{1,128}$/.test(v);
export function parseSelectedIntervals(value:unknown):MinuteInterval[] {
  if(!Array.isArray(value)||value.length>100)throw Error("Invalid selection");
  return value.map((x:unknown)=>{
    if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).sort().join(",")!=="endAt,startAt"||!("startAt" in x)||!("endAt" in x)||typeof x.startAt!=="string"||typeof x.endAt!=="string")throw Error("Invalid interval");
    for(const t of [x.startAt,x.endAt])if(!Number.isFinite(Date.parse(t))||new Date(t).toISOString()!==t)throw Error("Invalid instant");
    if(x.startAt>=x.endAt)throw Error("Invalid range");
    return {startAt:x.startAt,endAt:x.endAt};
  });
}
export function reconcileSpecialDecisions(periodId:string,employeeUserId:string,evidenceRows:readonly SpecialOvertimeRow[],decisions:readonly SpecialDecision[]):SpecialDecisionRow[] {
  const rows=new Map<string,SpecialDecisionRow>();
  for(const row of evidenceRows)for(const e of row.status==="EVIDENCE_READY"?row.evidence??[]:[]){
    const k=key(row.recordId,e.civilDate);
    if(rows.has(k)||e.scope.periodId!==periodId||e.scope.employeeUserId!==employeeUserId||e.scope.recordId!==row.recordId||e.scope.workDate!==row.workDate)throw Error("Invalid special scope");
    rows.set(k,{recordId:row.recordId,workDate:row.workDate,civilDate:e.civilDate,state:"UNDECIDED",evidence:e,decision:null});
  }
  const latest=new Map<string,SpecialDecision>();
  const versions=new Set<string>();
  for(const d of decisions){
    if(d.periodId!==periodId||d.employeeUserId!==employeeUserId||!validId(d.id)||!validId(d.recordId)||!Number.isSafeInteger(d.periodRevision)||d.periodRevision<1)throw Error("Invalid decision scope");
    const k=key(d.recordId,date(d.civilDate));const version=JSON.stringify([k,d.periodRevision]);
    if(versions.has(version))throw Error("Duplicate decision revision");versions.add(version);
    if(!latest.has(k)||latest.get(k)!.periodRevision<d.periodRevision)latest.set(k,d);
  }
  for(const [k,d] of latest){
    const r=rows.get(k)??{recordId:d.recordId,workDate:date(d.workDate),civilDate:date(d.civilDate),state:"STALE" as const,evidence:null,decision:null};
    let matching=false;
    try{
      if(r.evidence&&r.workDate===date(d.workDate)&&d.reviewerUserId!==employeeUserId&&validId(d.reviewerUserId)&&Number.isFinite(+d.decidedAt)&&d.reason.trim().length>=5&&d.reason.length<=2000&&d.dayKind===r.evidence.dayKind&&d.candidateMilliseconds===r.evidence.candidateMilliseconds){
        const s=validateSpecialOvertimeSelection(r.evidence,d.evidenceKey,parseSelectedIntervals(d.selectedIntervals));
        matching=s.selectedMilliseconds===d.selectedMilliseconds&&s.selectedNetMilliseconds===d.selectedNetMilliseconds&&s.selectedNightNetMilliseconds===d.selectedNightNetMilliseconds;
      }
    }catch{/* stale or corrupt evidence never transfers */}
    rows.set(k,{...r,state:matching?"RECORDED":"STALE",decision:d});
  }
  for (const r of rows.values()) {
    if (r.evidence?.candidateMilliseconds!==0) continue;
    const d=r.decision;
    if (!d || (d.candidateMilliseconds===0 && !decisions.some(p=>p.id!==d.id && p.recordId===r.recordId && date(p.civilDate)===r.civilDate && date(p.workDate)===r.workDate && p.periodRevision<d.periodRevision))) throw Error("Zero capacity requires prior decision");
  }
  return [...rows.values()].sort((a,b)=>a.workDate.localeCompare(b.workDate)||a.civilDate.localeCompare(b.civilDate)||a.recordId.localeCompare(b.recordId));
}
