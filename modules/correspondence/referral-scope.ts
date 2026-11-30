import { getReportingChain, type ReportingAssignment } from "./policy";

export const referralActions = ["skip_up", "down", "cross_unit", "same_unit"] as const;
export type ReferralAction = typeof referralActions[number];
export type ReferralDestination = "DIRECT_MANAGER" | ReferralAction;
export type ReferralNode = ReportingAssignment & { organizationUnitId: string };
export const referralPermission = (action: ReferralAction) => `correspondence.referral.${action}`;

/** Direction takes precedence over department: cross-unit never authorizes skipping an ancestor. */
export function referralClassifier(actorId: string, senderUserId: string | null, nodes: readonly ReferralNode[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const actor = byId.get(actorId);
  if (!actor?.active || actor.userId === senderUserId) return () => null;
  const ancestors = getReportingChain(actorId, nodes);
  const ancestorIds = new Set(ancestors.map(node => node.id));
  const ancestorUsers = new Set(ancestors.map(node => node.userId));
  return (targetId: string): ReferralDestination | null => {
    const target = byId.get(targetId);
    if (!target?.active || target.userId === actor.userId || target.userId === senderUserId) return null;
    if (ancestors[0]?.id === targetId) return "DIRECT_MANAGER";
    if (ancestorIds.has(targetId)) return "skip_up";
    if (ancestorUsers.has(target.userId)) return null; // No bypass using another assignment of a superior.
    // Reject targets with damaged or incomplete reporting paths, not just the selected node.
    const visitedIds = new Set([target.id]);
    const visitedUsers = new Set([target.userId]);
    let next = target.managerAssignmentId;
    let descendant = false;
    while (next) {
      const parent = byId.get(next);
      if (!parent?.active || visitedIds.has(next) || visitedUsers.has(parent.userId)) return null;
      if (parent.id === actorId) descendant = true;
      visitedIds.add(next);
      visitedUsers.add(parent.userId);
      next = parent.managerAssignmentId;
    }
    if (descendant) return "down";
    return actor.organizationUnitId === target.organizationUnitId ? "same_unit" : "cross_unit";
  };
}

export const destinationActions = [...referralActions, "direct_send"] as const;
export type DestinationAction = typeof destinationActions[number];
export const destinationModes = ["ALL", "SELECTED", "DIRECT_REPORTS", "NONE"] as const;
export type DestinationMode = typeof destinationModes[number];
export type DestinationRule = { action: string; mode: string; unitIds: string[]; targetAssignmentIds: string[]; version: number };
export const directSendPermission = "correspondence.referral.direct_send";
export const isDestinationAction = (value: unknown): value is DestinationAction => destinationActions.some(a => a === value);
export const isDestinationMode = (value: unknown): value is DestinationMode => destinationModes.some(m => m === value);

/** No rule preserves the previously granted direction. A stored invalid rule fails closed. */
export function destinationAllowed(rule: DestinationRule | undefined, actorId: string, target: Pick<ReferralNode, "id" | "organizationUnitId" | "managerAssignmentId">): boolean {
  if (!rule) return true;
  if (!isDestinationAction(rule.action) || !isDestinationMode(rule.mode)) return false;
  if (rule.mode === "ALL") return rule.unitIds.length === 0 && rule.targetAssignmentIds.length === 0;
  if (rule.mode === "NONE") return false;
  if (rule.mode === "DIRECT_REPORTS") return (rule.action === "down" || rule.action === "direct_send") && rule.unitIds.length === 0 && rule.targetAssignmentIds.length === 0 && target.managerAssignmentId === actorId;
  return rule.unitIds.includes(target.organizationUnitId) || rule.targetAssignmentIds.includes(target.id);
}

/** Exact allowlists, no arbitrary expressions or implicit person-wide access. */
export function parseDestinationRule(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("تنظیمات مقصد نامعتبر است.");
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(k => !["action", "mode", "unitIds", "targetAssignmentIds", "expectedVersion"].includes(k)) || !isDestinationAction(data.action) || !isDestinationMode(data.mode) || typeof data.expectedVersion !== "number" || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0 || data.expectedVersion >= 2147483647) throw new Error("تنظیمات مقصد نامعتبر است.");
  function ids(raw: unknown): string[] {
    if (!Array.isArray(raw) || raw.length > 100 || raw.some(id => typeof id !== "string" || !id.trim() || id.length > 128 || id.trim() !== id) || new Set(raw).size !== raw.length) throw new Error("فهرست مقصد نامعتبر است.");
    return raw as string[];
  }
  const unitIds = ids(data.unitIds), targetAssignmentIds = ids(data.targetAssignmentIds);
  if (data.mode === "SELECTED" ? !unitIds.length && !targetAssignmentIds.length : unitIds.length > 0 || targetAssignmentIds.length > 0) throw new Error("فهرست مقصد با نوع محدودیت سازگار نیست.");
  if (data.mode === "DIRECT_REPORTS" && data.action !== "down" && data.action !== "direct_send") throw new Error("این محدودیت فقط برای زیرمجموعه یا ارسال مستقیم مجاز است.");
  return { action: data.action, mode: data.mode, unitIds, targetAssignmentIds, expectedVersion: data.expectedVersion };
}
