import { parseQuantity, printQuantity, productiveTime, unit, type Unit, type DowntimeInterval } from "./execution-policy.ts";

export class PerformanceError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 422) { super(message); this.name = "PerformanceError"; this.statusCode = statusCode; }
}
export const PERFORMANCE_VIEW = "production.performance.view";
const ZERO = BigInt(0), HOUR = BigInt(3600000), PERCENT = BigInt(10000);
export type Interval = { id:string; machineId:string; acceptedAt:Date|null; submittedAt:Date|null };
export type Standard = { id:string; machineId:string; routingStepId:string; version:number; status:string; outputUnit:string; goodPerHour:string; activatedAt:Date|null; createdByUserId:string; approvedByUserId:string|null };
export type Observation = Interval & {
  operatorId:string; operatorName:string; machineName:string; operation:string; routingStepId:string; outputUnit:string; routeUnit:string|null;
  orderNumber:string; kitId:string; sequence:number; status:string; acceptedBy:string|null; submittedBy:string|null; verifiedBy:string|null; verifiedAt:Date|null;
  sessionStart:Date; sessionEnd:Date; matchesOrderAndRoute:boolean; good:string|null; rejected:string|null;
  downtimes:(DowntimeInterval & { reportedByUserId:string; decidedByUserId:string|null; decidedAt:Date|null })[];
  qualityRequired:boolean; inspections:{revision:number; released:boolean; method:string; proposedGood:string; proposedRejected:string; inspectorUserId:string; createdAt:Date}[];
  materialSigned:boolean;
};
const time=(d:Date|null)=>d instanceof Date?d.getTime():NaN;
const finite=(...ns:number[])=>ns.every(Number.isFinite);
const ratio=(a:bigint,b:bigint)=>{if(b<=ZERO)return null;const scaled=(a*PERCENT+b/BigInt(2))/b;return `${scaled/BigInt(100)}.${String(scaled%BigInt(100)).padStart(2,"0")}`;};
function decimal(v:bigint){return printQuantity(v);}
function minutes(ms:number){return (ms/60000).toFixed(2);}
export function chooseStandard(row:Observation,standards:Standard[]){
  const at=time(row.acceptedAt);
  const candidates=standards.filter(s=>s.machineId===row.machineId&&s.routingStepId===row.routingStepId&&["ACTIVE","RETIRED"].includes(s.status)&&finite(time(s.activatedAt))&&time(s.activatedAt)<=at).sort((a,b)=>time(b.activatedAt)-time(a.activatedAt));
  const s=candidates[0];
  if(!s||candidates[1]&&time(candidates[1].activatedAt)===time(s.activatedAt)||!s.approvedByUserId||s.approvedByUserId===s.createdByUserId||s.outputUnit!==row.outputUnit||!Number.isSafeInteger(s.version)||s.version<1)return null;
  try { return { ...s, rate:parseQuantity(s.goodPerHour,"METER") }; } catch { return null; }
}
export function evaluatePerformance(rows:Observation[],standards:Standard[],intervals:Interval[]){
  if(new Set(rows.map(r=>r.id)).size!==rows.length||new Set(intervals.map(r=>r.id)).size!==intervals.length)throw new PerformanceError("شناسه تکراری در شواهد عملکرد.");
  const totals=new Map<string,{operatorId:string; operatorName:string; machineId:string; machineName:string; stepId:string; operation:string; unit:Unit; standardId:string; version:number; rate:string; quality:string; count:number; good:bigint; rejected:bigint; eligibleMs:number; expectedNumerator:bigint}>();
  const details=rows.map(r=>{
    const start=time(r.acceptedAt),end=time(r.submittedAt),verified=time(r.verifiedAt);
    const base={id:r.id,operatorId:r.operatorId,operatorName:r.operatorName,machine:r.machineName,operation:r.operation,order:r.orderNumber,kitId:r.kitId,sequence:r.sequence,unit:r.outputUnit,status:r.status,materialSigned:r.materialSigned,submittedAt:r.submittedAt?.toISOString()??null};
    const skip=(reason:string)=>({...base,reason,good:null,rejected:null,elapsedMinutes:null,excludedMinutes:null,eligibleMinutes:null,standardVersion:null,standardRate:null,attainment:null,quality:null});
    if(r.status!=="VERIFIED")return skip("UNVERIFIED");
    if(!r.matchesOrderAndRoute||!r.operatorId||r.acceptedBy!==r.operatorId||r.submittedBy!==r.operatorId||!r.verifiedBy||r.verifiedBy===r.operatorId||!finite(start,end,verified,time(r.sessionStart),time(r.sessionEnd))||end<=start||verified<end||start<time(r.sessionStart)||end>time(r.sessionEnd)||end-start>57600000)return skip("INVALID_EVIDENCE");
    let u:Unit,g:bigint,b:bigint;
    try{u=unit(r.outputUnit);g=parseQuantity(r.good,u);b=parseQuantity(r.rejected,u,false);}catch{return skip("INVALID_EVIDENCE");}
    if(r.routeUnit!==u)return skip("UNKNOWN_ROUTE_UNIT");
    const overlap=intervals.some(x=>x.id!==r.id&&x.machineId===r.machineId&&finite(time(x.acceptedAt))&&time(x.acceptedAt)<end&&(x.submittedAt===null||!finite(time(x.submittedAt))||time(x.submittedAt)>start));
    if(overlap)return skip("MACHINE_OVERLAP");
    if(r.downtimes.some(d=>{const a=new Date(d.startsAt).getTime(),z=new Date(d.endsAt).getTime();return !finite(a,z)||z<=a||(a<end&&z>start&&(d.status==="REPORTED"||(d.status==="CONFIRMED"&&(!d.decidedByUserId||d.decidedByUserId===d.reportedByUserId||!finite(time(d.decidedAt))||time(d.decidedAt)<z))));}))return skip("DOWNTIME_UNRESOLVED");
    const t=productiveTime(r.acceptedAt!,r.submittedAt!,r.downtimes),ms=Math.round(t.eligibleMinutes*60000);
    if(ms<=0)return skip("NO_ELIGIBLE_TIME");
    const q=r.inspections[0];
    // A reinspection may include work after submission that is not captured by the observed interval.
    if(r.inspections.length>1)return skip("REINSPECTION");
    if((r.qualityRequired&&!q)||(q&&(!q.released||q.revision!==1||q.proposedGood!==decimal(g)||q.proposedRejected!==decimal(b)||q.inspectorUserId===r.operatorId||q.inspectorUserId===r.verifiedBy||!finite(time(q.createdAt))||time(q.createdAt)<end||time(q.createdAt)>verified||!["FULL","SAMPLE"].includes(q.method))))return skip("QUALITY_EVIDENCE");
    const quality=q?.method??"QUANTITY_ONLY";
    const standard=chooseStandard(r,standards);
    const info={...base,good:decimal(g),rejected:decimal(b),elapsedMinutes:minutes(end-start),excludedMinutes:minutes(end-start-ms),eligibleMinutes:minutes(ms),quality};
    if(!standard)return {...info,reason:"NO_STANDARD",standardVersion:null,standardRate:null,attainment:null};
    const expected=standard.rate*BigInt(ms);
    const key=JSON.stringify([r.operatorId,r.machineId,r.routingStepId,u,standard.id,quality]);
    const v=totals.get(key)??{operatorId:r.operatorId,operatorName:r.operatorName,machineId:r.machineId,machineName:r.machineName,stepId:r.routingStepId,operation:r.operation,unit:u,standardId:standard.id,version:standard.version,rate:decimal(standard.rate),quality,count:0,good:ZERO,rejected:ZERO,eligibleMs:0,expectedNumerator:ZERO};
    v.count++;v.good+=g;v.rejected+=b;v.eligibleMs+=ms;v.expectedNumerator+=expected;totals.set(key,v);
    return {...info,reason:null,standardVersion:standard.version,standardRate:decimal(standard.rate),attainment:ratio(g*HOUR,expected)};
  });
  const groups=[...totals.values()].map(v=>{const {good,rejected,eligibleMs,expectedNumerator,...rest}=v;return {...rest,good:decimal(good),rejected:decimal(rejected),eligibleMinutes:minutes(eligibleMs),attainment:ratio(good*HOUR,expectedNumerator),rejectedShare:ratio(rejected,good+rejected)};});
  const comparableCounts=new Map<string,number>();
  const groupKey=(g:typeof groups[number])=>JSON.stringify([g.machineId,g.stepId,g.unit,g.standardId,g.quality]);
  for(const g of groups)if(g.count>=3)comparableCounts.set(groupKey(g),(comparableCounts.get(groupKey(g))??0)+1);
  return {details,groups:groups.map(g=>({...g,comparable:g.count>=3&&(comparableCounts.get(groupKey(g))??0)>=2})),total:rows.length,scored:details.filter(r=>r.reason===null).length};
}
