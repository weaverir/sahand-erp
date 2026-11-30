import { getReportingChain, returnPermission, type ReportingAssignment } from "./policy";
import { parseWorkflowDefinition, workflowId, WorkflowTemplateError, MAX_VERSIONS, stageApplies, conditionUnitIds, type WorkflowConditionContext, type WorkflowDefinition } from "./workflow-template-policy";

export type PreviewAssignment = ReportingAssignment & { organizationUnitId: string; name: string; unit: string; title: string | null };
export type PreviewStage = { index: number; title: string; action: "REVIEW" | "APPROVAL"; dueHours: number | null; from: PreviewAssignment; recipients: PreviewAssignment[]; parallel: boolean; directSend: boolean; reviewGate?: true };
export type PreviewHop = { from: PreviewAssignment; to: PreviewAssignment; permission: string };
export type PreviewPerson = Pick<PreviewAssignment, "id" | "name" | "unit" | "title">;
export type WorkflowPreview = { sender: PreviewPerson; stages: (Omit<PreviewStage, "from" | "recipients"> & { from: PreviewPerson; recipients: PreviewPerson[] })[]; returnMode: WorkflowDefinition["returnMode"]; priority: WorkflowDefinition["priority"]; returnHops: { from: PreviewPerson; to: PreviewPerson; permission: string }[]; closer: PreviewPerson; issues: { stage: number | null; message: string }[]; templateName: string; version: number; checkedAt: string; conditionContext?: WorkflowConditionContext };
export function parsePreviewInput(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new WorkflowTemplateError("درخواست شبیه‌سازی نامعتبر است.");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== 3 || !["templateId", "version", "senderAssignmentId"].every(k => Object.hasOwn(row,k)) || typeof row.version !== "number" || !Number.isSafeInteger(row.version) || row.version < 1 || row.version > MAX_VERSIONS) throw new WorkflowTemplateError("درخواست شبیه‌سازی نامعتبر است.");
  return { templateId: workflowId(row.templateId), version: row.version, senderAssignmentId: workflowId(row.senderAssignmentId) };
}
/** Resolve an exact published definition against one active organization snapshot. No grants or writes. */
export function resolveWorkflowPreview(raw: unknown, senderId: string, rows: readonly PreviewAssignment[]) {
  const definition = parseWorkflowDefinition(raw);
  if (!definition.stages.length) throw new WorkflowTemplateError("الگوی منتشرشده بدون مرحله است.",409);
  // The existing letter engine has one current reviewer. Do not invent a coordinator for an initial parallel group.
  if (definition.stages[0].recipients.length !== 1) throw new WorkflowTemplateError("در موتور فعلی، مرحله نخست باید یک گیرنده داشته باشد. گروه موازی را بعد از یک مرحله تک‌گیرنده قرار دهید.",409);
  if (rows.length > 2000 || new Set(rows.map(r=>r.id)).size !== rows.length) throw new WorkflowTemplateError("فهرست انتصاب‌ها بیش از ظرفیت یا نامعتبر است.",409);
  const byId = new Map(rows.map(r=>[r.id,r]));
  function required(id: string | null | undefined, message: string): PreviewAssignment {
    const row = id ? byId.get(id) : undefined;
    if (!row?.active) throw new WorkflowTemplateError(message,409);
    getReportingChain(row.id, rows); // Detect missing ancestors and duplicate identities, including alternate assignments.
    return row;
  }
  const sender = required(senderId,"انتصاب فرستنده فعال نیست.");
  const seenUsers = new Set([sender.userId]);
  let coordinator = sender;
  const path = [sender];
  const stages: PreviewStage[] = [];
  const conditionContext: WorkflowConditionContext | undefined = conditionUnitIds(definition).length ? {senderUnitId:workflowId(sender.organizationUnitId), decisions:[]} : undefined;
  for (const [index, stage] of definition.stages.entries()) {
    if (stage.condition) {
      const included = stageApplies(stage,sender.organizationUnitId);
      conditionContext!.decisions.push({index,title:stage.title,unitId:stage.condition.unitId,included});
      if (!included) continue;
    }
    const recipients = stage.recipients.map(recipient => {
      const id = recipient.kind === "FIXED" ? recipient.assignmentId : recipient.kind === "SENDER_MANAGER" ? sender.managerAssignmentId : stages.at(-1)?.recipients[0]?.managerAssignmentId;
      const row = required(id,`گیرنده مرحله ${index+1} فعال یا قابل حل نیست.`);
      if (seenUsers.has(row.userId)) throw new WorkflowTemplateError(`هویت تکراری در مرحله ${index+1}؛ فرستنده یا گیرنده قبلی نمی‌تواند دوباره در مسیر قرار گیرد.`,409);
      seenUsers.add(row.userId);
      return row;
    });
    const parallel = recipients.length > 1;
    stages.push({ index, title: stage.title, action: stage.action, dueHours: stage.dueHours, from: coordinator, recipients, parallel, ...(stage.reviewGate ? {reviewGate:true as const} : {}), directSend: index === 0 && recipients[0].id !== sender.managerAssignmentId });
    // A parallel batch returns to its delegator. Only a singleton advances the main route.
    if (!parallel) { coordinator=recipients[0]; path.push(coordinator); }
  }
  const returnHops: PreviewHop[] = [];
  if (definition.returnMode === "CHAIN") {
    for (let i=path.length-1;i>0;i--) returnHops.push({from:path[i],to:path[i-1],permission:returnPermission(definition.returnMode)});
  } else {
    // For SELECTIVE, simulate one legal choice (direct to sender), not all possible alternatives.
    returnHops.push({from:coordinator,to:sender,permission:returnPermission(definition.returnMode)});
  }
  const closer = returnHops[returnHops.length-1].from;
  return { sender, stages, returnMode:definition.returnMode, priority:definition.priority, returnHops, closer, ...(conditionContext ? {conditionContext} : {}) };
}
