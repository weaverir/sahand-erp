/** Pure business rules for hierarchical correspondence; no DB writes. */
export type LetterPriority = "NORMAL" | "URGENT";
export type LetterDecision = "APPROVE_AND_FORWARD" | "REJECT" | "CLOSE_AT_TOP" | "REFER" | "REPLY_AND_CLOSE" | "RETURN_RESPONSE" | "CLOSE_AFTER_RESPONSE";

export interface ReportingAssignment {
  id: string;
  userId: string;
  managerAssignmentId: string | null;
  active: boolean;
}

export class CorrespondencePolicyError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "CorrespondencePolicyError";
  }
}

/** The direct supervisor must be active. A missing supervisor means top of hierarchy. */
export function getDirectManager(
  senderAssignmentId: string,
  assignments: readonly ReportingAssignment[],
): ReportingAssignment | null {
  const byId = new Map(assignments.map((assignment) => [assignment.id, assignment]));
  const sender = byId.get(senderAssignmentId);
  if (!sender?.active) throw new CorrespondencePolicyError("SENDER_INACTIVE", "مسئولیت فرستنده فعال نیست.");
  if (!sender.managerAssignmentId) return null;
  const manager = byId.get(sender.managerAssignmentId);
  if (!manager?.active) throw new CorrespondencePolicyError("MANAGER_UNAVAILABLE", "مدیر مستقیم فعال نیست.");
  if (manager.id === sender.id) throw new CorrespondencePolicyError("CYCLE", "چرخه در ساختار سازمانی وجود دارد.");
  return manager;
}

/** Detect cycles in the complete reporting chain before sending a letter. */
export function getReportingChain(
  senderAssignmentId: string,
  assignments: readonly ReportingAssignment[],
): ReportingAssignment[] {
  const chain: ReportingAssignment[] = [];
  const visited = new Set<string>([senderAssignmentId]);
  const sender = assignments.find(a => a.id === senderAssignmentId);
  const users = new Set(sender ? [sender.userId] : []);
  let currentId = senderAssignmentId;
  while (true) {
    const manager = getDirectManager(currentId, assignments);
    if (!manager) return chain;
    if (visited.has(manager.id) || users.has(manager.userId)) throw new CorrespondencePolicyError("CYCLE", "چرخه در ساختار سازمانی وجود دارد.");
    visited.add(manager.id);
    users.add(manager.userId);
    chain.push(manager);
    currentId = manager.id;
  }
}

/** Use the sender's Tehran/Persian month, not the server's local calendar month. */
export function persianMonthKey(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new Error("Invalid date");
  const parts = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
    timeZone: "Asia/Tehran", year: "numeric", month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  if (!year || !month) throw new Error("Invalid Persian month");
  return `${year}-${month.padStart(2, "0")}`;
}

export function assertUrgentLetterQuota(input: {
  priority: LetterPriority;
  urgentSentInPersianMonth: number;
}): void {
  if (!Number.isSafeInteger(input.urgentSentInPersianMonth) || input.urgentSentInPersianMonth < 0) {
    throw new CorrespondencePolicyError("INVALID_COUNT", "تعداد نامه‌ها نامعتبر است.");
  }
  if (input.priority === "URGENT" && input.urgentSentInPersianMonth >= 2) {
    throw new CorrespondencePolicyError("URGENT_QUOTA_EXCEEDED", "سهمیه دو نامه فوری این ماه تکمیل شده است.");
  }
}

/** Only the current assigned reviewer may make the next decision. */
export function validateLetterDecision(input: {
  actorAssignmentId: string;
  currentReviewerAssignmentId: string;
  decision: LetterDecision;
  nextManagerAssignmentId: string | null;
}): void {
  if (input.actorAssignmentId !== input.currentReviewerAssignmentId) {
    throw new CorrespondencePolicyError("NOT_CURRENT_REVIEWER", "این نامه در کارتابل شما نیست.");
  }
  if (input.decision === "APPROVE_AND_FORWARD" && !input.nextManagerAssignmentId) {
    throw new CorrespondencePolicyError("TOP_REACHED", "نامه به بالاترین مسئولیت رسیده است.");
  }
  if (input.decision === "CLOSE_AT_TOP" && input.nextManagerAssignmentId) {
    throw new CorrespondencePolicyError("NOT_TOP", "هنوز مسئولیت بالاتری وجود دارد.");
  }
}

/** New actions require an explicit note and current document version. */
export function validateReferralAction(input: {
  decision: LetterDecision; note: string; expectedVersion?: number; actualVersion: number;
  actorUserId: string; senderUserId: string; targetUserId?: string;
}): void {
  const newAction = input.decision === "REFER" || input.decision === "REPLY_AND_CLOSE";
  if ((newAction || input.expectedVersion !== undefined) && input.expectedVersion !== input.actualVersion) throw new CorrespondencePolicyError("STALE_VERSION", "نامه تغییر کرده است؛ دوباره بارگذاری کنید.");
  if (!newAction) return;
  if (!input.note.trim()) throw new CorrespondencePolicyError("NOTE_REQUIRED", "متن پاراف یا پاسخ الزامی است.");
  if (input.actorUserId === input.senderUserId) throw new CorrespondencePolicyError("SELF_REVIEW", "فرستنده نمی‌تواند نامه خود را تأیید کند.");
  if (input.decision === "REFER" && (!input.targetUserId || input.targetUserId === input.actorUserId || input.targetUserId === input.senderUserId)) {
    throw new CorrespondencePolicyError("INVALID_TARGET", "گیرنده پاراف باید شخص دیگری غیر از فرستنده و ارجاع‌دهنده باشد.");
  }
}

/** Return policy is fixed at creation; legacy rows have no policy. */
export const returnModes = ["DIRECT", "CHAIN", "SELECTIVE"] as const;
export type ReturnMode = typeof returnModes[number];
export const returnPermission = (mode: ReturnMode) => `correspondence.return.${mode.toLowerCase()}`;
export const MAX_ROUTE_DEPTH = 128;
export function isReturnMode(value: unknown): value is ReturnMode {
  return returnModes.some(mode => mode === value);
}
export function assertRecordedPath(path: readonly string[], sender: string, current: string) {
  if (path.length < 2 || path.length > MAX_ROUTE_DEPTH || path[0] !== sender || path.at(-1) !== current || new Set(path).size !== path.length || path.some(id => !id)) {
    throw new CorrespondencePolicyError("INVALID_PATH", "مسیر ثبت‌شده نامه نامعتبر است؛ بررسی مدیریتی لازم است.");
  }
}
export function returnCandidates(mode: ReturnMode, path: readonly string[]): string[] {
  if (mode === "DIRECT") return [path[0]];
  if (mode === "CHAIN") return [path[path.length - 2]];
  return path.slice(0, -1).reverse();
}
export function planReturn(mode: ReturnMode, path: readonly string[], selected?: string) {
  const candidates = returnCandidates(mode, path);
  const target = mode === "SELECTIVE" ? selected : candidates[0];
  if (!target || !candidates.includes(target) || (mode !== "SELECTIVE" && selected !== undefined)) {
    throw new CorrespondencePolicyError("INVALID_RETURN_TARGET", "مقصد پاسخ باید مطابق مسیر ثبت‌شده و شیوه بازگشت نامه باشد.");
  }
  return { target, final: target === path[0], nextPath: target === path[0] ? [...path] : path.slice(0, path.indexOf(target) + 1) };
}
