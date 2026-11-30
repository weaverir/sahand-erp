import type { previewDailyDeficits } from "./daily-deficit-policy";
import type { reconcileScheduledPremium } from "./scheduled-premium-reconciliation";
import type { ScheduledPremiumRow } from "./scheduled-premium-policy";
import type { UnscheduledPremiumRow } from "./unscheduled-premium-policy";
import type { SpecialOvertimeRow } from "./special-overtime-evidence";
import { normalizeWorkIntervals, type MinuteInterval } from "./monthly-work-policy";

type IssueCode = "DEFICIT_EVIDENCE" | "PENDING_CORRECTION" | "LEAVE_PRESENCE_CONFLICT" | "LEAVE_RETURN_REVIEW" | "OVERLAPPING_LEAVE" | "SCHEDULED_EVIDENCE" | "STALE_OVERTIME" | "OVERTIME_REVIEW" | "OVERTIME_UNDECIDED" | "UNSCHEDULED_EVIDENCE" | "ALLOCATION_PENDING" | "ALLOCATION_REVIEW" | "SPECIAL_REVIEW" | "SPECIAL_UNDECIDED" | "CARRY_REVIEW" | "NOT_ELAPSED";
type Issue = {code:IssueCode;workDate:string;recordId:string|null;civilDate:string|null;reasons:string[]};
type RecordEvidence = {recordId:string;workDate:string;presence:readonly MinuteInterval[];pendingCorrection:boolean;relevant:boolean};
type LeaveEvidence = {startAt:Date;endAt:Date;returnNeedsReview:boolean};

/** A read-only issue index, not a close authorization or a payable summary.
 * Origin and civil date remain separate; overlapping source issues are not
 * additive durations. Inputs must come from one trusted database snapshot. */
export function buildMonthlyReconciliationReview(input:{periodStartsAt:Date;periodEndsAt:Date;asOf:Date;
  records:readonly RecordEvidence[];leaves:readonly LeaveEvidence[];
  deficits:ReturnType<typeof previewDailyDeficits>["rows"];
  scheduled:readonly ScheduledPremiumRow[];ordinary:ReturnType<typeof reconcileScheduledPremium>["rows"];
  unscheduled:readonly UnscheduledPremiumRow[];special:readonly SpecialOvertimeRow[]}) {
  const start=+input.periodStartsAt,end=+input.periodEndsAt,now=+input.asOf;
  if (![start,end,now].every(Number.isFinite)||start>=end) throw new Error("Invalid reconciliation period");
  const issues=new Map<string,Issue>();
  const add=(code:IssueCode,workDate:string,recordId:string|null=null,civilDate:string|null=null,reasons:readonly string[]=[])=>{
    const key=JSON.stringify([workDate,recordId,civilDate,code]);
    const previous=issues.get(key);
    issues.set(key,{code,workDate,recordId,civilDate,reasons:[...new Set([...(previous?.reasons??[]),...reasons])].sort()});
  };
  const clip=(a:number,b:number)=>[Math.max(a,start),Math.min(b,end)] as const;
  const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"});
  const day=(t:number)=>{const parts=formatter.formatToParts(t);return ["year","month","day"].map(k=>parts.find(p=>p.type===k)?.value).join("-");};
  const leaves=input.leaves.map(l=>{
    if(!Number.isFinite(+l.startAt)||!Number.isFinite(+l.endAt)||+l.startAt>=+l.endAt)throw new Error("Invalid leave evidence");
    return {...l,range:clip(+l.startAt,+l.endAt)};
  }).filter(l=>l.range[0]<l.range[1]).sort((a,b)=>a.range[0]-b.range[0]);
  // Report overlapping approved leave rather than treating unioned coverage
  // as evidence that both ledger debits are valid. No ledger refund here.
  for(let i=0;i<leaves.length;i++){
    const l=leaves[i];
    if(l.returnNeedsReview)add("LEAVE_RETURN_REVIEW",day(l.range[0]));
    for(let j=i+1;j<leaves.length&&leaves[j].range[0]<l.range[1];j++)add("OVERLAPPING_LEAVE",day(leaves[j].range[0]));
  }
  const seen=new Set<string>();
  for(const record of input.records){
    if(seen.has(record.recordId))throw new Error("Duplicate reconciliation record");
    seen.add(record.recordId);
    if(!record.relevant)continue;
    if(record.pendingCorrection)add("PENDING_CORRECTION",record.workDate,record.recordId);
    for(const [a,b] of normalizeWorkIntervals(record.presence,true)){
      const [s,e]=clip(a,b);
      for(const l of leaves){const overlap=Math.max(s,l.range[0]);if(overlap<Math.min(e,l.range[1]))add("LEAVE_PRESENCE_CONFLICT",record.workDate,record.recordId,day(overlap));}
    }
  }
  for(const r of input.deficits){if(r.status==="REVIEW_REQUIRED")add("DEFICIT_EVIDENCE",r.workDate,null,null,r.reasons);else if(r.status==="NOT_ELAPSED")add("NOT_ELAPSED",r.workDate);}
  for(const r of input.scheduled){if(r.status==="REVIEW_REQUIRED")add("SCHEDULED_EVIDENCE",r.workDate,r.recordId,null,r.reasons);else if(r.status==="NOT_ELAPSED")add("NOT_ELAPSED",r.workDate,r.recordId);}
  for(const r of input.ordinary){if(r.status==="STALE")add("STALE_OVERTIME",r.workDate);else if(r.status==="REVIEW_REQUIRED")add("OVERTIME_REVIEW",r.workDate);else if(r.status==="UNDECIDED")add("OVERTIME_UNDECIDED",r.workDate);else if(r.status==="NOT_ELAPSED")add("NOT_ELAPSED",r.workDate);}
  for(const r of input.unscheduled){
    if(r.status==="REVIEW_REQUIRED")add("UNSCHEDULED_EVIDENCE",r.workDate,r.recordId,null,r.reasons);
    else if(r.status==="NOT_ELAPSED")add("NOT_ELAPSED",r.workDate,r.recordId);
    else for(const s of r.slices??[]){if(s.allocationStatus==="PENDING")add("ALLOCATION_PENDING",r.workDate,r.recordId,s.civilDate);else if(s.allocationStatus==="REVIEW_REQUIRED")add("ALLOCATION_REVIEW",r.workDate,r.recordId,s.civilDate);}
  }
  for(const r of input.special){
    if(r.status==="REVIEW_REQUIRED")add("SPECIAL_REVIEW",r.workDate,r.recordId);
    else if(r.status==="CARRY_REVIEW")add("CARRY_REVIEW",r.workDate,r.recordId);
    else if(r.status==="NOT_ELAPSED")add("NOT_ELAPSED",r.workDate,r.recordId);
    else if(r.status==="EVIDENCE_READY")for(const e of r.evidence??[])add("SPECIAL_UNDECIDED",r.workDate,r.recordId,e.civilDate);
  }
  const rows=[...issues.values()].sort((a,b)=>a.workDate.localeCompare(b.workDate)||(a.recordId??"").localeCompare(b.recordId??"")||(a.civilDate??"").localeCompare(b.civilDate??"")||a.code.localeCompare(b.code));
  return {schemaVersion:1 as const,previewOnly:true as const,asOf:input.asOf.toISOString(),issues:rows,
    reviewIssueCount:rows.filter(r=>r.code!=="NOT_ELAPSED").length,notElapsedIssueCount:rows.filter(r=>r.code==="NOT_ELAPSED").length};
}
