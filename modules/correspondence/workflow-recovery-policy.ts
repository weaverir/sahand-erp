import { workflowId, WorkflowTemplateError } from "./workflow-template-policy";
import { readWorkflowRun, stageRecipients, type WorkflowRun, type RunPerson } from "./workflow-run-policy";
export const WORKFLOW_RECOVER = "correspondence.referral.workflow_recover";
export const MAX_EXTENSION_HOURS = 168;
export type RecoveryCommand = { expectedVersion: number; reason: string } & ({ kind: "EXTEND_DEADLINE"; hours: number } | { kind: "REPLACE_NEXT"; assignmentId: string });
export function parseRecoveryCommand(raw: unknown): RecoveryCommand {
  const fail = (): never => { throw new WorkflowTemplateError("درخواست رفع توقف نامعتبر است."); };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail();
  const r = raw as Record<string, unknown>;
  if (Object.keys(r).length !== 4 || !Object.hasOwn(r,"kind") || !Object.hasOwn(r,"expectedVersion") || !Object.hasOwn(r,"reason") || typeof r.expectedVersion !== "number" || !Number.isSafeInteger(r.expectedVersion) || r.expectedVersion < 0 || r.expectedVersion >= 2147483647 || typeof r.reason !== "string" || r.reason.trim().length < 5 || r.reason.trim().length > 1000) return fail();
  const base = { expectedVersion:r.expectedVersion, reason:r.reason.trim() };
  if (r.kind === "EXTEND_DEADLINE" && Object.hasOwn(r,"hours") && typeof r.hours === "number" && Number.isInteger(r.hours) && r.hours >= 1 && r.hours <= MAX_EXTENSION_HOURS) return { ...base,kind:r.kind,hours:r.hours };
  if (r.kind === "REPLACE_NEXT" && Object.hasOwn(r,"assignmentId")) return {...base,kind:r.kind,assignmentId:workflowId(r.assignmentId)};
  return fail();
}
/** Only an unopened singleton changes. Subsequent parallel groups retain members but
 * use the new coordinator. The published definition and traversed path are untouched. */
export function replaceNextRecipient(run:WorkflowRun, step:number, person:RunPerson):WorkflowRun {
  const next=run.stages[step+1];
  if (!next || next.parallelRecipients || person.assignmentId===next.assignmentId || person.userId===next.userId || person.userId===run.senderUserId || run.stages.some(s=>stageRecipients(s).some(p=>p.userId===person.userId))) throw new WorkflowTemplateError("گیرنده جایگزین نامعتبر یا تکراری است.",409);
  let coordinatorChanged=false;
  return readWorkflowRun({...run,stages:run.stages.map((s,i)=>{
    if(i===step+1){coordinatorChanged=true;return {...s,...person};}
    if(i>step+1 && coordinatorChanged){if(s.parallelRecipients)return {...s,...person};coordinatorChanged=false;}
    return s;
  })});
}
