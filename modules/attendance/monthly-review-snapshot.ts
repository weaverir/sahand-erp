import { createHash } from "node:crypto";
import { monthlyEmploymentScope } from "./monthly-employment-scope";
import { parseDeficitPreview } from "./deficit-preview-view";

/** Stable evidence for a review artifact, not a permission or payroll value.
 * Exclude only the preview clock, retaining actual recorded timestamps. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const row = value as Record<string, unknown>;
  return `{${Object.keys(row).filter(k=>k!=="asOf").sort().map(k=>`${JSON.stringify(k)}:${canonical(row[k])}`).join(",")}}`;
}
export function reviewPayloadKey(payload: unknown): string {
  return createHash("sha256").update(canonical(payload)).digest("hex");
}
const id = (x: unknown): x is string => typeof x === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
export function buildReviewSnapshot(raw: unknown, scope: {periodId:string;employeeUserId:string;periodRevision:number;firstDate:string;lastDate:string}) {
  if (!id(scope.periodId)||!id(scope.employeeUserId)||!Number.isSafeInteger(scope.periodRevision)||scope.periodRevision<1) throw Error("Invalid scope");
  // Normalize Dates exactly like the protected JSON response.
  const envelope = JSON.parse(JSON.stringify(raw)) as Record<string,unknown>;
  const view = parseDeficitPreview({...envelope,previewOnly:true},scope.periodId,scope.employeeUserId);
  const c=view.finalCandidate,s=view.unified?.summary;
  if (!c||!s||!view.calendar||!view.specialOptions||c.blockers.length||!s.periodElapsed||view.unified!.issues.length||!['OPEN','REOPENED'].includes(view.periodStatus)) throw Error("Unresolved candidate");
  const first=Date.parse(scope.firstDate),last=Date.parse(scope.lastDate);
  if(!Number.isFinite(first)||!Number.isFinite(last)||view.rows.length!==(last-first)/86400000+1||view.rows.some((r,i)=>Date.parse(r.workDate)!==first+i*86400000||!r.detail))throw Error("Incomplete calendar");
  const exact=envelope.reviewExactEvidence;
  if(exact&&typeof exact==="object"&&"employment" in exact){
    const value=exact.employment;
    if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid employment evidence");
    const e=value as Record<string,unknown>;
    if(typeof e.hireDate!=="string"||!(e.terminationDate===null||typeof e.terminationDate==="string")||e.firstDate!==scope.firstDate||e.lastDate!==scope.lastDate)throw Error("Invalid employment evidence");
    const window=monthlyEmploymentScope({hireDate:new Date(`${e.hireDate}T00:00:00Z`),terminationDate:e.terminationDate===null?null:new Date(`${e.terminationDate}T00:00:00Z`)},scope.firstDate,scope.lastDate);
    if(!window.boundary||!window.intersectsPeriod||window.hireDate!==e.hireDate||window.terminationDate!==e.terminationDate||view.rows.some(r=>!window.containsOrigin(r.workDate)&&(r.status!=="NO_OBLIGATION"||Object.values(r.detail.milliseconds).some(Boolean))))throw Error("Invalid employment evidence");
  }
  const states=envelope.reviewRecordStates;
  if (!Array.isArray(states)||new Set(states.map(r=>r?.id)).size!==states.length||states.some(r=>!id(r?.id)||r.status!=="APPROVED"||!id(r.approvedByUserId)||r.approvedByUserId===scope.employeeUserId||typeof r.approvedAt!=="string"||!Number.isFinite(Date.parse(r.approvedAt))||Date.parse(r.approvedAt)>Date.parse(view.asOf))) throw Error("Unapproved attendance");
  if(!Array.isArray(envelope.scheduledDecisionHistory))throw Error("Missing ordinary history");
  // The actual server-provided exact evidence, not totals submitted by a client.
  const evidence={exact:envelope.reviewExactEvidence,schedule:envelope.scheduleEvidence,ordinaryCandidates:envelope.scheduledOvertimePreview,ordinary:envelope.scheduledOvertimeReconciliation,ordinaryHistory:envelope.scheduledDecisionHistory,scheduled:envelope.scheduledPremiumPreview,unscheduled:envelope.unscheduledPremiumPreview,special:envelope.specialOvertimeDecisionPreview,records:states};
  if(Object.values(evidence).some(v=>v===undefined||v===null))throw Error("Incomplete evidence");
  const payload={schemaVersion:1,reviewOnly:true,payrollIntegrated:false,...scope,summary:s,candidate:c,days:view.rows,calendar:view.calendar,evidence};
  const evidenceKey=reviewPayloadKey(payload);
  return {payload,evidenceKey,calculatedAt:view.asOf,metrics:{required:s.origin.required,compensated:s.origin.compensated,remainingDeficit:s.origin.remainingDeficit,approvedOvertime:c.approvedOvertime,paidPresence:c.totals.paidPresence}};
}
