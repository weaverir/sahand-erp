import { MAX_STAGES, MAX_RECIPIENTS, MAX_STAGE_RECIPIENTS, parseWorkflowCommand, type WorkflowDraft, type WorkflowStage } from "./workflow-template-policy";

export function recipientCount(stages: readonly WorkflowStage[]) {
  return stages.reduce((sum, stage) => sum + stage.recipients.length, 0);
}
export function canAppendStage(stages: readonly WorkflowStage[]) {
  return stages.length < MAX_STAGES && recipientCount(stages) < MAX_RECIPIENTS;
}
export function canAppendRecipient(stages: readonly WorkflowStage[], index: number) {
  return Number.isInteger(index) && index >= 0 && index < stages.length && stages[index].recipients.length < MAX_STAGE_RECIPIENTS && recipientCount(stages) < MAX_RECIPIENTS;
}
export function appendWorkflowStage(stages: readonly WorkflowStage[]) {
  if (!canAppendStage(stages)) return null;
  const stage: WorkflowStage = { title: `مرحله ${stages.length + 1}`, action: "APPROVAL", dueHours: null, recipients: [stages.length === 0 ? { kind: "SENDER_MANAGER" } : { kind: "FIXED", assignmentId: "" }] };
  return { stages: [...stages, stage], selectedIndex: stages.length };
}
export function moveWorkflowStage(stages: readonly WorkflowStage[], from: number, to: number) {
  if (![from, to].every(i => Number.isInteger(i) && i >= 0 && i < stages.length) || from === to) return null;
  const next = [...stages];
  const [stage] = next.splice(from, 1);
  next.splice(to, 0, stage);
  return { stages: next, selectedIndex: to };
}
export function removeWorkflowStage(stages: readonly WorkflowStage[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= stages.length) return null;
  const next = stages.filter((_, i) => i !== index);
  return { stages: next, selectedIndex: Math.min(index, next.length - 1) };
}
// A previous-manager selector is relative to the actual previous stage, not to an old index.
// Never silently rewrite selectors after reordering or removal.
export function stageIssues(stages: readonly WorkflowStage[], activeIds: ReadonlySet<string>): string[][] {
  return stages.map((stage, index) => {
    const errors = new Set<string>();
    if (!stage.title.trim()) errors.add("عنوان مرحله را وارد کنید.");
    if (!stage.recipients.length) errors.add("حداقل یک گیرنده لازم است.");
    const seen = new Set<string>();
    for (const recipient of stage.recipients) {
      const key = recipient.kind === "FIXED" ? `FIXED:${recipient.assignmentId}` : recipient.kind;
      if (seen.has(key)) errors.add("گیرنده تکراری در این مرحله.");
      seen.add(key);
      if (recipient.kind === "FIXED" && !activeIds.has(recipient.assignmentId)) errors.add("گیرنده ثابت را از انتصاب‌های فعال انتخاب کنید.");
      if (recipient.kind === "SENDER_MANAGER" && index !== 0) errors.add("مدیر مستقیم فرستنده فقط در مرحله اول قابل انتخاب است.");
      if (recipient.kind === "PREVIOUS_MANAGER" && (index === 0 || (stages[index - 1].recipients.length !== 1 || !!stages[index - 1].condition))) errors.add("مدیر مرحله قبل به یک گیرنده یکتا در مرحله قبلی نیاز دارد.");
    }
    if(stage.reviewGate && (index===0||stage.recipients.length<2||stages[index-1]?.recipients.length!==1||stages[index-1]?.action!=="REVIEW"||stages.some(s=>s.condition)||stages.filter(s=>s.reviewGate).length!==1))errors.add("بررسی تکمیلی فقط برای یک گروه موازی پس از بررسی تک‌گیرنده، بدون شرط واحد مجاز است.");
    if (stage.condition && index === 0) errors.add("مرحله اول نمی‌تواند شرطی باشد.");
    if (stage.dueHours !== null && (!Number.isInteger(stage.dueHours) || stage.dueHours < 1 || stage.dueHours > 720)) errors.add("مهلت باید بین ۱ تا ۷۲۰ ساعت باشد.");
    return [...errors];
  });
}
export function inspectWorkflowDraft(draft: WorkflowDraft, activeIds: ReadonlySet<string>) {
  const byStage = stageIssues(draft.definition.stages, activeIds);
  const errors: string[] = [];
  try { parseWorkflowCommand({ kind: "CREATE", ...draft }); }
  catch (error) { errors.push(error instanceof Error ? error.message : "ساختار الگو معتبر نیست."); }
  if (byStage.some(issues => issues.length)) errors.push("موارد مشخص‌شده در مراحل را اصلاح کنید.");
  const publishErrors: string[] = [];
  if (!draft.definition.stages.length) publishErrors.push("برای انتشار حداقل یک مرحله لازم است.");
  const seen = new Set<string>();
  for (const stage of draft.definition.stages) for (const r of stage.recipients) {
    if (r.kind !== "FIXED") continue;
    if (seen.has(r.assignmentId)) {
      if (!publishErrors.includes("یک انتصاب ثابت در چند مرحله تکرار شده است.")) publishErrors.push("یک انتصاب ثابت در چند مرحله تکرار شده است.");
    }
    seen.add(r.assignmentId);
  }
  return { byStage, errors, publishErrors };
}
