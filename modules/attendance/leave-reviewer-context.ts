import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { LeaveReviewerContext } from "./leave-request-policy";
export { canReviewCurrentLeave } from "./leave-request-policy";
export async function getLeaveReviewerContext(client: Pick<Prisma.TransactionClient, "user">, actorId: string, now = new Date()): Promise<LeaveReviewerContext | null> {
  const roleWhere = { isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], role: { isActive: true } };
  const actor = await client.user.findUnique({ where: { id: actorId }, select: {
    isActive: true, isSystem: true, accessLevel: true,
    roles: { where: roleWhere, select: { role: { select: { key: true } } } },
    employeeAssignments: { where: { status: "ACTIVE", startDate: { lte: now }, OR: [{ endDate: null }, { endDate: { gt: now } }] }, select: {
      id: true, organizationUnitId: true, roles: { where: roleWhere, select: { role: { select: { key: true } } } },
    } },
  } });
  if (!actor?.isActive || actor.isSystem || actor.accessLevel !== "ERP") return null;
  return { roleKeys: new Set([...actor.roles.map(r => r.role.key), ...actor.employeeAssignments.flatMap(a => a.roles.map(r => r.role.key))]), reviewerAssignments: actor.employeeAssignments.map(a => ({ id: a.id, organizationUnitId: a.organizationUnitId, roleKeys: a.roles.map(r => r.role.key) })) };
}
