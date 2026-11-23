import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { ClosedMonthlyPeriodError } from "@/modules/attendance/monthly-period-lock-policy";
import {
  recurringAssignmentAffectedInterval,
  type RecurringAssignmentDates,
} from "./recurring-assignment-period-policy";

export { recurringAssignmentAffectedInterval } from "./recurring-assignment-period-policy";

/** Must run inside the same transaction as the assignment mutation. */
export async function assertRecurringAssignmentWritable(
  tx: Prisma.TransactionClient,
  dates: RecurringAssignmentDates,
): Promise<void> {
  const { startsAt, endsAt } = recurringAssignmentAffectedInterval(dates);
  const periods = endsAt === null
    ? await tx.$queryRaw<Array<{ status: string }>>`
        SELECT "status" FROM "AttendanceMonthlyPeriod"
        WHERE "endsAt" > ${startsAt}
        ORDER BY "startsAt", "id" FOR UPDATE
      `
    : await tx.$queryRaw<Array<{ status: string }>>`
        SELECT "status" FROM "AttendanceMonthlyPeriod"
        WHERE "endsAt" > ${startsAt} AND "startsAt" < ${endsAt}
        ORDER BY "startsAt", "id" FOR UPDATE
      `;
  if (periods.some((period) => period.status === "CLOSED")) {
    throw new ClosedMonthlyPeriodError();
  }
}
