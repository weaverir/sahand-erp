import { workflowId, MAX_VERSIONS, MAX_STAGES, MAX_STAGE_RECIPIENTS, MAX_RECIPIENTS, WorkflowTemplateError, parseWorkflowDefinition, type WorkflowConditionContext } from "./workflow-template-policy";
import { resolveWorkflowPreview, type PreviewAssignment } from "./workflow-preview-policy";

export const WORKFLOW_USE = "correspondence.referral.workflow_use";
export const WORKFLOW_STEP = "correspondence.referral.workflow_step";
export type WorkflowSelection = { templateId: string; version: number };
export type RunPerson = { assignmentId: string; userId: string };
export type ReviewOutcome = "STANDARD" | "EXTRA_REVIEW";
export type RunStage = { title: string; action: "REVIEW" | "APPROVAL"; dueHours: number | null; assignmentId: string; userId: string; parallelRecipients?: RunPerson[]; reviewGate?: "PENDING" | ReviewOutcome };
export const MAX_WORKFLOW_ROUND = 50;
export type WorkflowRun = WorkflowSelection & { workflowRound?: number; name: string; senderAssignmentId: string; senderUserId: string; priority: "NORMAL" | "URGENT"; returnMode: "DIRECT" | "CHAIN" | "SELECTIVE"; stages: RunStage[]; conditionContext?: WorkflowConditionContext };
const invalid = (): never => { throw new WorkflowTemplateError("مسیر ثبت‌شده گردش نامعتبر است.",409); };
export function parseWorkflowSelection(raw: unknown): WorkflowSelection {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid();
  const row = raw as Record<string, unknown>;
  if (Object.keys(row).length !== 2 || !Object.hasOwn(row,"templateId") || !Object.hasOwn(row,"version") || typeof row.version !== "number" || !Number.isSafeInteger(row.version) || row.version < 1 || row.version > MAX_VERSIONS) return invalid();
  return {templateId:workflowId(row.templateId),version:row.version};
}
export function isExecutableDefinition(raw: unknown) {
  const definition = parseWorkflowDefinition(raw);
  return definition.stages.length > 0 && definition.stages[0].recipients.length === 1;
}
export function stageRecipients(stage: RunStage): RunPerson[] {
  return stage.parallelRecipients ?? [{assignmentId:stage.assignmentId,userId:stage.userId}];
}
export function resolveWorkflowRun(selection: WorkflowSelection, name: string, definition: unknown, senderAssignmentId: string, rows: readonly PreviewAssignment[]): WorkflowRun {
  const plan=resolveWorkflowPreview(definition,senderAssignmentId,rows);
  return {...selection,name,senderAssignmentId:plan.sender.id,senderUserId:plan.sender.userId,priority:plan.priority,returnMode:plan.returnMode,...(plan.conditionContext?{conditionContext:plan.conditionContext}:{}),stages:plan.stages.map(s=>({title:s.title,action:s.action,dueHours:s.dueHours,assignmentId:s.parallel?s.from.id:s.recipients[0].id,userId:s.parallel?s.from.userId:s.recipients[0].userId,...(s.reviewGate?{reviewGate:"PENDING" as const}:{}),...(s.parallel?{parallelRecipients:s.recipients.map(r=>({assignmentId:r.id,userId:r.userId}))}:{})}))};
}
/** Only server-created snapshots are accepted. Fail closed if stored data is inconsistent. */
export function readWorkflowRun(raw: unknown): WorkflowRun {
  if (!raw || typeof raw!=="object" || Array.isArray(raw)) return invalid();
  const r=raw as Record<string,unknown>;
  const selection=parseWorkflowSelection({templateId:r.templateId,version:r.version});
  const round=r.workflowRound;
  if (Object.hasOwn(r,"workflowRound") && (typeof round!=="number"||!Number.isInteger(round)||round<0||round>MAX_WORKFLOW_ROUND)) return invalid();
  if (typeof r.name!=="string"||!r.name.trim()||r.name.length>120||(r.priority!=="NORMAL"&&r.priority!=="URGENT")||(r.returnMode!=="DIRECT"&&r.returnMode!=="CHAIN"&&r.returnMode!=="SELECTIVE")||!Array.isArray(r.stages)||!r.stages.length||r.stages.length>MAX_STAGES) return invalid();
  const senderAssignmentId=workflowId(r.senderAssignmentId),senderUserId=workflowId(r.senderUserId);
  const ids=new Set([senderAssignmentId]),users=new Set([senderUserId]);
  let coordinator={assignmentId:senderAssignmentId,userId:senderUserId};
  let count=0;
  const stages:RunStage[]=r.stages.map((value:unknown,index:number)=>{
    if (!value||typeof value!=="object"||Array.isArray(value)) return invalid();
    const s=value as Record<string,unknown>;
    if (typeof s.title!=="string"||!s.title.trim()||s.title.length>100||(s.action!=="REVIEW"&&s.action!=="APPROVAL")||(s.dueHours!==null&&(typeof s.dueHours!=="number"||!Number.isInteger(s.dueHours)||s.dueHours<1||s.dueHours>720))) return invalid();
    const assignmentId=workflowId(s.assignmentId),userId=workflowId(s.userId);
    function unique(person:RunPerson) {
      if(ids.has(person.assignmentId)||users.has(person.userId)||++count>MAX_RECIPIENTS) return invalid();
      ids.add(person.assignmentId);users.add(person.userId);return person;
    }
    const gate=s.reviewGate;
    if(Object.hasOwn(s,"reviewGate") && (gate!=="PENDING"&&gate!=="STANDARD"&&gate!=="EXTRA_REVIEW"))return invalid();
    if(gate && !Object.hasOwn(s,"parallelRecipients"))return invalid();
    const base:RunStage={title:s.title,action:s.action,dueHours:s.dueHours,assignmentId,userId,...(gate==="PENDING"||gate==="STANDARD"||gate==="EXTRA_REVIEW"?{reviewGate:gate}:{})};
    if(Object.hasOwn(s,"parallelRecipients")) {
      if(index===0||assignmentId!==coordinator.assignmentId||userId!==coordinator.userId||!Array.isArray(s.parallelRecipients)||s.parallelRecipients.length<2||s.parallelRecipients.length>MAX_STAGE_RECIPIENTS) return invalid();
      const parallelRecipients=s.parallelRecipients.map((value:unknown)=>{
        if(!value||typeof value!=="object"||Array.isArray(value))return invalid();
        const p=value as Record<string,unknown>;
        return unique({assignmentId:workflowId(p.assignmentId),userId:workflowId(p.userId)});
      });
      return {...base,parallelRecipients};
    }
    coordinator=unique({assignmentId,userId});
    return base;
  });
  const gateIndex=stages.findIndex(s=>s.reviewGate);
  if(gateIndex>=0 && (stages.filter(s=>s.reviewGate).length!==1 || Object.hasOwn(r,"conditionContext") || gateIndex===0 || stages[gateIndex-1].parallelRecipients || stages[gateIndex-1].action!=="REVIEW"))return invalid();
  let conditionContext: WorkflowConditionContext | undefined;
  if (Object.hasOwn(r,"conditionContext")) {
    const raw = r.conditionContext;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return invalid();
    const c = raw as Record<string,unknown>;
    if (Object.keys(c).length!==2 || !Array.isArray(c.decisions) || !c.decisions.length || c.decisions.length>=MAX_STAGES) return invalid();
    const senderUnitId=workflowId(c.senderUnitId);
    let previous=0, skipped=0;
    const total=stages.length+c.decisions.filter((d:unknown)=>!!d&&typeof d==="object"&&(d as Record<string,unknown>).included===false).length;
    if (total>MAX_STAGES) return invalid();
    const decisions=c.decisions.map((value:unknown)=>{
      if (!value || typeof value!=="object" || Array.isArray(value)) return invalid();
      const d=value as Record<string,unknown>;
      if (Object.keys(d).length!==4 || typeof d.index!=="number" || !Number.isInteger(d.index) || d.index<=previous || d.index>=total || typeof d.title!=="string" || !d.title.trim() || d.title.length>100 || typeof d.included!=="boolean") return invalid();
      const unitId=workflowId(d.unitId);
      if (d.included!==(unitId===senderUnitId)) return invalid();
      if (d.included && stages[d.index-skipped]?.title!==d.title) return invalid();
      previous=d.index;
      if (!d.included) skipped++;
      return {index:d.index,title:d.title,unitId,included:d.included};
    });
    conditionContext={senderUnitId,decisions};
  }
  return {...selection,...(typeof round==="number"?{workflowRound:round}:{}),name:r.name,senderAssignmentId,senderUserId,priority:r.priority,returnMode:r.returnMode,stages,...(conditionContext?{conditionContext}:{})};
}
export function validateRunPosition(run: WorkflowRun, letter: {senderAssignmentId:string;senderUserId:string;returnMode?:string|null;priority:string;workflowStep:number;routeStack:string[];currentReviewerAssignmentId:string|null;returnStarted:boolean;responseDeliveredAt:Date|null}) {
  const step=letter.workflowStep;
  if(run.senderAssignmentId!==letter.senderAssignmentId||run.senderUserId!==letter.senderUserId||run.returnMode!==letter.returnMode||run.priority!==letter.priority||!Number.isInteger(step)||step<0||step>run.stages.length) return invalid();
  const gateIndex=run.stages.findIndex(s=>s.reviewGate);
  if(gateIndex>=0){
    const outcome=run.stages[gateIndex].reviewGate;
    if(outcome==="PENDING"?step>=gateIndex:step<gateIndex||(outcome==="STANDARD"&&step===gateIndex))return invalid();
  }
  const path=[run.senderAssignmentId,...run.stages.slice(0,Math.min(step+1,run.stages.length)).filter(s=>!s.parallelRecipients).map(s=>s.assignmentId)];
  if(!letter.returnStarted && (letter.routeStack.length!==path.length||letter.routeStack.some((id,i)=>id!==path[i])||letter.currentReviewerAssignmentId!==path.at(-1))) return invalid();
  if(letter.returnStarted && (step!==run.stages.length||letter.routeStack.length<2||letter.routeStack.length>path.length||letter.routeStack.some((id,i)=>id!==path[i])||letter.currentReviewerAssignmentId!==letter.routeStack.at(-1))) return invalid();
  if(letter.responseDeliveredAt&&!letter.returnStarted) return invalid();
  return step<run.stages.length ? run.stages[step] : null;
}
/** Resolve only the immediate, predeclared optional review group. No default outcome. */
export function resolveReviewOutcome(run:WorkflowRun,step:number,outcome:unknown,rejected:boolean):{plan:WorkflowRun;nextStep:number} {
  const gate=run.stages[step+1];
  if(rejected||gate?.reviewGate!=="PENDING"){
    if(outcome!==undefined)return invalid();
    return {plan:run,nextStep:rejected?step:step+1};
  }
  if(outcome!=="STANDARD"&&outcome!=="EXTRA_REVIEW")throw new WorkflowTemplateError("نتیجه بررسی تکمیلی را صریحاً انتخاب کنید.",409);
  const plan=readWorkflowRun({...run,stages:run.stages.map((s,i)=>i===step+1?{...s,reviewGate:outcome}:s)});
  return {plan,nextStep:step+(outcome==="STANDARD"?2:1)};
}
export function deadlineFor(stage: RunStage | undefined, now: Date) { return stage?.dueHours ? new Date(now.getTime()+stage.dueHours*3600000) : null; }
