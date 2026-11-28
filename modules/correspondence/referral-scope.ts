import { getReportingChain, type ReportingAssignment } from "./policy";

export const referralActions = ["skip_up", "down", "cross_unit", "same_unit"] as const;
export type ReferralAction = typeof referralActions[number];
export type ReferralDestination = "DIRECT_MANAGER" | ReferralAction;
export type ReferralNode = ReportingAssignment & { organizationUnitId: string };
export const referralPermission = (action: ReferralAction) => `correspondence.referral.${action}`;

/** Direction takes precedence over department: cross-unit never authorizes skipping an ancestor. */
export function referralClassifier(actorId: string, senderUserId: string, nodes: readonly ReferralNode[]) {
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
