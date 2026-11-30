import type { Prisma } from "@/generated/prisma/client";

export class ManagerChainError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}

/** Validate the prospective reporting path inside the existing assignment write transaction. */
export async function assertManagerChain(
  tx: Pick<Prisma.TransactionClient, "employeeAssignment">,
  subject: { id?: string; userId: string },
  managerId: string | null,
  at: Date,
) {
  if (!Number.isFinite(+at)) throw new ManagerChainError("تاریخ بررسی زنجیره نامعتبر است.");
  if (!managerId) return;
  const seenIds = new Set(subject.id ? [subject.id] : []);
  const seenUsers = new Set([subject.userId]);
  let next: string | null = managerId;
  while (next) {
    if (seenIds.has(next) || seenIds.size >= 100) throw new ManagerChainError("زنجیره مدیران دارای چرخه یا طول نامعتبر است.");
    const manager: {
      id: string;
      userId: string;
      managerAssignmentId: string | null;
      status: string;
      startDate: Date;
      endDate: Date | null;
      user: { isActive: boolean; accessLevel: string };
    } | null = await tx.employeeAssignment.findUnique({
      where: { id: next },
      select: { id: true, userId: true, managerAssignmentId: true, status: true, startDate: true, endDate: true, user: { select: { isActive: true, accessLevel: true } } },
    });
    if (!manager || manager.status !== "ACTIVE" || manager.startDate > at || (manager.endDate && manager.endDate <= at) || !manager.user.isActive || manager.user.accessLevel !== "ERP") {
      throw new ManagerChainError("یکی از مدیران زنجیره فعال یا معتبر نیست.");
    }
    if (seenUsers.has(manager.userId)) throw new ManagerChainError("یک شخص نمی‌تواند در زنجیره مدیران خودش تکرار شود.");
    seenIds.add(manager.id);
    seenUsers.add(manager.userId);
    next = manager.managerAssignmentId;
  }
}
