import { CorrespondencePolicyError } from "./policy";

export const referralKinds = ["ACTION", "INFORMATION", "REVIEW", "APPROVAL", "FOLLOW_UP"] as const;
export type ReferralKind = typeof referralKinds[number];
export type ReferralPriority = "NORMAL" | "URGENT";
export type ParallelTarget = { assignmentId: string; note: string; dueAt: string | null; referralKind: ReferralKind; priority: ReferralPriority };
export const nestedReferralPermission = "correspondence.referral.delegate";
export const MAX_REFERRAL_DEPTH = 8;
export const MAX_NESTED_LETTER_REFERRALS = 200;
export type ParallelCommand = { kind: "CREATE"; expectedVersion: number; assignmentId: string; targets: ParallelTarget[] } | { kind: "DELEGATE"; expectedVersion: number; parentReferralId: string; targets: ParallelTarget[] } | { kind: "REPLY" | "INTERIM_REPLY" | "WORKFLOW_APPROVE" | "WORKFLOW_REJECT"; expectedVersion: number; referralId: string; note: string };
const invalid = () => new CorrespondencePolicyError("INVALID_PARALLEL", "اطلاعات پاراف نامعتبر است.");
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function exactKeys(obj: Record<string, unknown>, keys: string[]) {
  if (Object.keys(obj).length !== keys.length || keys.some(k => !Object.hasOwn(obj, k))) throw invalid();
}
function id(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw invalid();
  return value;
}
function note(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 5000) throw invalid();
  return value.trim();
}
export function parseParallelCommand(raw: unknown, now: Date): ParallelCommand {
  const x = record(raw);
  const expectedVersion = x.expectedVersion;
  if (typeof expectedVersion !== "number" || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw invalid();
  if (x.kind === "REPLY" || x.kind === "INTERIM_REPLY" || x.kind === "WORKFLOW_APPROVE" || x.kind === "WORKFLOW_REJECT") {
    exactKeys(x, ["kind", "expectedVersion", "referralId", "note"]);
    return { kind: x.kind, expectedVersion, referralId: id(x.referralId), note: note(x.note) };
  }
  if (x.kind !== "CREATE" && x.kind !== "DELEGATE") throw invalid();
  exactKeys(x, ["kind", "expectedVersion", x.kind === "CREATE" ? "assignmentId" : "parentReferralId", "targets"]);
  if (!Array.isArray(x.targets) || x.targets.length < 1 || x.targets.length > 10) throw invalid();
  const seen = new Set<string>();
  const targets: ParallelTarget[] = x.targets.map((rawTarget): ParallelTarget => {
    const t = record(rawTarget);
    exactKeys(t, ["assignmentId", "note", "dueAt", ...["referralKind", "priority"].filter(k => Object.hasOwn(t, k))]);
    const referralKind = Object.hasOwn(t, "referralKind") ? t.referralKind : "ACTION";
    const priority = Object.hasOwn(t, "priority") ? t.priority : "NORMAL";
    if (!referralKinds.some(k => k === referralKind) || (priority !== "NORMAL" && priority !== "URGENT")) throw invalid();
    if (referralKind === "INFORMATION" && t.dueAt !== null) throw invalid();
    const assignmentId = id(t.assignmentId);
    if (seen.has(assignmentId)) throw invalid();
    seen.add(assignmentId);
    let dueAt: string | null = null;
    if (t.dueAt !== null) {
      if (typeof t.dueAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(t.dueAt)) throw invalid();
      const d = new Date(t.dueAt);
      if (!Number.isFinite(d.getTime()) || d.toISOString() !== t.dueAt || d <= now) throw invalid();
      dueAt = t.dueAt;
    }
    return { assignmentId, note: note(t.note), dueAt, referralKind: referralKind as ReferralKind, priority };
  });
  return x.kind === "CREATE" ? { kind: "CREATE", expectedVersion, assignmentId: id(x.assignmentId), targets } : { kind: "DELEGATE", expectedVersion, parentReferralId: id(x.parentReferralId), targets };
}
export function assertParallelVersion(expected: number, actual: number) {
  if (expected !== actual) throw new CorrespondencePolicyError("STALE_VERSION", "نامه تغییر کرده است؛ دوباره بارگذاری کنید.");
}
export function assertNoOpenReferrals(count: number) {
  if (!Number.isSafeInteger(count) || count !== 0) throw new CorrespondencePolicyError("OPEN_REFERRALS", "ابتدا همه پاراف‌های باز باید پاسخ داده شوند.");
}
export function assertParallelTargets(actor: string, sender: string, targets: readonly { userId: string }[]) {
  const users = new Set<string>();
  if (actor === sender || !targets.length) throw invalid();
  for (const t of targets) {
    if (!t.userId || t.userId === actor || t.userId === sender || users.has(t.userId)) throw invalid();
    users.add(t.userId);
  }
}

/** Deadline indicators are evaluated on the server; no state transition or penalty. */
export function referralDeadlineState(referral: { status: string; dueAt: Date | null }, now: Date): "OVERDUE" | "DUE_SOON" | "NONE" {
  if (referral.status !== "PENDING" || !referral.dueAt) return "NONE";
  const remaining = referral.dueAt.getTime() - now.getTime();
  if (!Number.isFinite(remaining)) return "NONE";
  return remaining <= 0 ? "OVERDUE" : remaining <= 24 * 60 * 60 * 1000 ? "DUE_SOON" : "NONE";
}

/** Display the recorded tree in stable sibling order. Invalid legacy links never recurse indefinitely. */
export function orderReferralTree<T extends { id: string; parentReferralId?: string | null }>(rows: readonly T[]): { row: T; depth: number }[] {
  const ids = new Set(rows.map(row => row.id));
  const children = new Map<string, T[]>();
  const roots: T[] = [];
  for (const row of rows) {
    if (!row.parentReferralId || !ids.has(row.parentReferralId)) roots.push(row);
    else {
      const siblings = children.get(row.parentReferralId) ?? [];
      siblings.push(row);
      children.set(row.parentReferralId, siblings);
    }
  }
  const result: { row: T; depth: number }[] = [];
  const seen = new Set<string>();
  function append(root: T) {
    const stack = [{ row: root, depth: 0 }];
    while (stack.length) {
      const next = stack.pop();
      if (!next || seen.has(next.row.id)) continue;
      seen.add(next.row.id);
      result.push(next);
      if (next.depth >= MAX_REFERRAL_DEPTH - 1) continue;
      const descendants = children.get(next.row.id) ?? [];
      for (let i = descendants.length - 1; i >= 0; i--) stack.push({ row: descendants[i], depth: next.depth + 1 });
    }
  }
  for (const root of roots) append(root);
  for (const row of rows) if (!seen.has(row.id)) append(row);
  return result;
}
