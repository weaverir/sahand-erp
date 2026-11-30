export const WORKFLOW_VIEW = "correspondence.referral.workflow_view";
export const WORKFLOW_EDIT = "correspondence.referral.workflow_edit";
export const WORKFLOW_PUBLISH = "correspondence.referral.workflow_publish";
export const MAX_TEMPLATES = 200;
export const MAX_VERSIONS = 100;
export const MAX_STAGES = 20;
export const MAX_STAGE_RECIPIENTS = 10;
export const MAX_RECIPIENTS = 50;
export type Recipient = { kind: "FIXED"; assignmentId: string } | { kind: "SENDER_MANAGER" } | { kind: "PREVIOUS_MANAGER" };
export type WorkflowCondition = { kind: "SENDER_UNIT"; unitId: string };
export type WorkflowStage = { title: string; action: "REVIEW" | "APPROVAL"; dueHours: number | null; recipients: Recipient[]; condition?: WorkflowCondition; reviewGate?: true };
export type WorkflowDefinition = { schemaVersion: 1; priority: "NORMAL" | "URGENT"; returnMode: "DIRECT" | "CHAIN" | "SELECTIVE"; stages: WorkflowStage[] };
export type WorkflowDraft = { name: string; definition: WorkflowDefinition };
export type WorkflowCommand = ({ kind: "CREATE" } & WorkflowDraft) | ({ kind: "SAVE"; id: string; expectedRevision: number } & WorkflowDraft) | { kind: "PUBLISH"; id: string; expectedRevision: number };
export class WorkflowTemplateError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}
const invalid = (message = "ساختار الگوی گردش معتبر نیست."): never => { throw new WorkflowTemplateError(message); };
function object(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return invalid();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some(k => !Object.hasOwn(row, k))) return invalid();
  return row;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || [...value].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return invalid();
  return value.trim();
}
export function workflowId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) return invalid("شناسه نامعتبر است.");
  return value;
}
function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value >= 2147483647) return invalid("نسخه نامعتبر است.");
  return value;
}
export function parseWorkflowDefinition(value: unknown): WorkflowDefinition {
  const row = object(value, ["schemaVersion", "priority", "returnMode", "stages"]);
  if (row.schemaVersion !== 1 || (row.priority !== "NORMAL" && row.priority !== "URGENT") || (row.returnMode !== "DIRECT" && row.returnMode !== "CHAIN" && row.returnMode !== "SELECTIVE") || !Array.isArray(row.stages) || row.stages.length > MAX_STAGES) return invalid();
  let count = 0;
  const stages: WorkflowStage[] = row.stages.map((value, index) => {
    const conditional = !!value && typeof value === "object" && Object.hasOwn(value, "condition");
    const gated = !!value && typeof value === "object" && Object.hasOwn(value, "reviewGate");
    const stage = object(value, ["title", "action", "dueHours", "recipients", ...(conditional ? ["condition"] : []), ...(gated ? ["reviewGate"] : [])]);
    if (gated && stage.reviewGate !== true) return invalid();
    let condition: WorkflowCondition | undefined;
    if (conditional) {
      const c = object(stage.condition, ["kind", "unitId"]);
      if (index === 0 || c.kind !== "SENDER_UNIT") return invalid("مرحله نخست الزامی است و فقط شرط واحد فرستنده پشتیبانی می‌شود.");
      condition = { kind: "SENDER_UNIT", unitId: workflowId(c.unitId) };
    }
    if ((stage.action !== "REVIEW" && stage.action !== "APPROVAL") || (stage.dueHours !== null && (typeof stage.dueHours !== "number" || !Number.isInteger(stage.dueHours) || stage.dueHours < 1 || stage.dueHours > 720)) || !Array.isArray(stage.recipients) || !stage.recipients.length || stage.recipients.length > MAX_STAGE_RECIPIENTS) return invalid();
    count += stage.recipients.length;
    const seen = new Set<string>();
    const recipients: Recipient[] = stage.recipients.map((candidate: unknown) => {
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return invalid();
      const kind = (candidate as Record<string, unknown>).kind;
      if (kind === "FIXED") {
        const id = workflowId(object(candidate, ["kind", "assignmentId"]).assignmentId);
        if (seen.has(id)) return invalid("گیرنده تکراری در یک مرحله.");
        seen.add(id);
        return { kind, assignmentId: id };
      }
      object(candidate, ["kind"]);
      if (kind !== "SENDER_MANAGER" && kind !== "PREVIOUS_MANAGER") return invalid();
      if (seen.has(kind) || (kind === "SENDER_MANAGER" && index !== 0) || (kind === "PREVIOUS_MANAGER" && (index === 0 || ((row.stages as WorkflowStage[])[index - 1].recipients.length !== 1 || Object.hasOwn((row.stages as WorkflowStage[])[index - 1], "condition"))))) return invalid("گیرنده پویا در این مرحله قابل تعیین نیست.");
      seen.add(kind);
      return { kind };
    });
    return { title: text(stage.title, 100), action: stage.action, dueHours: stage.dueHours, recipients, ...(condition ? { condition } : {}), ...(gated ? { reviewGate: true as const } : {}) };
  });
  const gates = stages.filter(s => s.reviewGate);
  if (gates.length) {
    const i = stages.findIndex(s => s.reviewGate);
    const prior = stages[i - 1];
    if (gates.length !== 1 || stages.some(s => s.condition) || !prior || prior.action !== "REVIEW" || prior.recipients.length !== 1 || stages[i].recipients.length < 2) return invalid("بررسی تکمیلی فقط برای یک گروه موازی پس از بررسی تک‌گیرنده، بدون ترکیب با شرط واحد مجاز است.");
  }
  if (count > MAX_RECIPIENTS) return invalid("تعداد گیرندگان بیش از حد مجاز است.");
  return { schemaVersion: 1, priority: row.priority, returnMode: row.returnMode, stages };
}
export function parseWorkflowCommand(value: unknown): WorkflowCommand {
  const kind = value && typeof value === "object" ? (value as Record<string, unknown>).kind : undefined;
  if (kind === "PUBLISH") {
    const row = object(value, ["kind", "id", "expectedRevision"]);
    return { kind, id: workflowId(row.id), expectedRevision: revision(row.expectedRevision) };
  }
  if (kind !== "CREATE" && kind !== "SAVE") return invalid();
  const row = object(value, kind === "CREATE" ? ["kind", "name", "definition"] : ["kind", "id", "expectedRevision", "name", "definition"]);
  const draft = { name: text(row.name, 120), definition: parseWorkflowDefinition(row.definition) };
  return kind === "CREATE" ? { kind, ...draft } : { kind, id: workflowId(row.id), expectedRevision: revision(row.expectedRevision), ...draft };
}
export function fixedAssignmentIds(definition: WorkflowDefinition) {
  return [...new Set(definition.stages.flatMap(s => s.recipients.flatMap(r => r.kind === "FIXED" ? [r.assignmentId] : [])))];
}
export function assertPublishable(definition: WorkflowDefinition, active: ReadonlyMap<string, string>) {
  if (!definition.stages.length) throw new WorkflowTemplateError("حداقل یک مرحله برای انتشار لازم است.", 409);
  const users = new Set<string>();
  for (const stage of definition.stages) for (const recipient of stage.recipients) {
    if (recipient.kind !== "FIXED") continue;
    const userId = active.get(recipient.assignmentId);
    if (!userId) throw new WorkflowTemplateError("یک گیرنده ثابت فعال نیست.", 409);
    if (users.has(userId)) throw new WorkflowTemplateError("گیرنده ثابت تکراری در مسیر گردش.", 409);
    users.add(userId);
  }
}

/** Conditions are evaluated only against the server-resolved sender assignment. */
export function conditionUnitIds(definition: WorkflowDefinition): string[] {
  return [...new Set(definition.stages.flatMap(stage => stage.condition ? [stage.condition.unitId] : []))];
}
export function stageApplies(stage: WorkflowStage, senderUnitId: string): boolean {
  return !stage.condition || stage.condition.unitId === workflowId(senderUnitId);
}
export type WorkflowConditionDecision = { index: number; title: string; unitId: string; included: boolean };
export type WorkflowConditionContext = { senderUnitId: string; decisions: WorkflowConditionDecision[] };
