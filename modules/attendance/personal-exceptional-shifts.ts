import type { Prisma } from "@/generated/prisma/client";
import { getTehranWorkDateBounds } from "./tehran-work-date-bounds";
import { exceptionalInterval } from "./exceptional-shift-policy";

export const PERSONAL_EXCEPTIONAL_LIMIT = 50;

/** Shared personal schedule/feed. No client-selected employee or assignment.
 * This is a read of approved records, not a recalculation of payable duty.
 */
export async function readPersonalExceptionalShifts(tx: Prisma.TransactionClient, actor: string, now: Date) {
  const rows = await tx.exceptionalShift.findMany({
    where: {
      status: { in: ["APPROVED", "CANCELLED"] }, endsAt: { gt: now },
      employeeAssignment: {
        userId: actor, isPrimary: true, assignmentType: "PRIMARY", status: "ACTIVE",
        user: { isActive: true, accessLevel: "ERP" },
      },
    },
    select: {
      id: true, employeeAssignmentId: true, workDate: true, startsAt: true, endsAt: true,
      mandatory: true, title: true, status: true, version: true, reviewedAt: true, reviewedByUserId: true, cancelledAt: true, cancelledByUserId: true,
      employeeAssignment: { select: { userId: true, isPrimary: true, assignmentType: true, status: true, startDate: true, endDate: true } },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: PERSONAL_EXCEPTIONAL_LIMIT + 1,
  });
  let limited = rows.length > PERSONAL_EXCEPTIONAL_LIMIT;
  const shifts = [];
  for (const row of rows.slice(0, PERSONAL_EXCEPTIONAL_LIMIT)) {
    const a = row.employeeAssignment;
    const cancelled = row.status === "CANCELLED";
    if (a.userId !== actor || !a.isPrimary || a.assignmentType !== "PRIMARY" || a.status !== "ACTIVE" ||
        a.startDate > row.startsAt || (a.endDate !== null && a.endDate < row.endsAt) || row.endsAt <= now ||
        (!cancelled && row.status !== "APPROVED") || !row.reviewedAt || row.reviewedAt > now || row.version !== (cancelled ? 3 : 2)) {
      limited = true;
      continue;
    }
    try {
      exceptionalInterval({ ...row, status: "APPROVED" }, row.workDate);
      if (cancelled && (!row.cancelledByUserId || !row.cancelledAt || !Number.isFinite(row.cancelledAt.getTime()) || row.cancelledAt < row.reviewedAt || row.cancelledAt > now || row.cancelledAt >= getTehranWorkDateBounds(row.workDate).startsAt)) throw new Error("Invalid cancellation");
    } catch {
      limited = true;
      continue;
    }
    shifts.push({
      id: row.id, version: row.version, title: row.title, workDate: row.workDate.toISOString().slice(0, 10),
      startsAt: row.startsAt.toISOString(), endsAt: row.endsAt.toISOString(),
      mandatory: row.mandatory, reviewedAt: row.reviewedAt.toISOString(),
      ...(cancelled && row.cancelledAt ? { cancelledAt: row.cancelledAt.toISOString() } : {}),
    });
  }
  return { shifts, limited };
}
