import 'server-only';
import type { Prisma } from '@/generated/prisma/client';
import { calculateEarlyReturn } from './leave-early-return-policy';
import { assertAttendanceIntervalWritable } from './monthly-period-write-guard';
import { ClosedMonthlyPeriodError } from './monthly-period-lock-policy';
import { currentJalaliMonth } from './jalali-monthly-period';

export type EarlyReturnResult = { status: 'NONE' } | { status: 'REVIEW_REQUIRED' } | { status: 'APPLIED'; refundedMinutes: number; usedMinutes: number };

/** Called only by the verified punch transaction AFTER GPS, face and liveness pass.
 * The caller already holds the user lock. Do not expose this as a client command.
 */
export async function applyVerifiedLeaveReturn(tx: Prisma.TransactionClient, employeeUserId: string, event: { id: string; occurredAt: Date; eventType: string; geofencePassed: boolean | null; source: string }): Promise<EarlyReturnResult> {
  if (event.eventType !== 'CHECK_IN' || event.geofencePassed !== true || event.source !== 'PWA') return { status: 'NONE' };
  const returnedAt = event.occurredAt;
  const matches = await tx.leaveRequest.findMany({ where: { employeeUserId, status: 'APPROVED', startAt: { lte: returnedAt }, endAt: { gt: returnedAt } }, select: { id: true }, take: 2 });
  if (!matches.length) return { status: 'NONE' };
  if (matches.length !== 1) {
    await tx.auditLog.create({ data: { actorUserId: employeeUserId, action: 'EARLY_LEAVE_RETURN_REVIEW_REQUIRED', entityType: 'AttendanceEvent', entityId: event.id, details: { reason: 'OVERLAPPING_LEAVE' } } });
    return { status: 'REVIEW_REQUIRED' };
  }
  const id = matches[0].id;
  await tx.$queryRaw`SELECT id FROM "LeaveRequest" WHERE id = ${id} FOR UPDATE`;
  const leave = await tx.leaveRequest.findUnique({ where: { id }, include: { ledgerEntries: true } });
  if (!leave || leave.employeeUserId !== employeeUserId || leave.status !== 'APPROVED' || leave.startAt > returnedAt || leave.endAt <= returnedAt) return { status: 'NONE' };
  if (leave.earlyReturn !== null) return { status: 'REVIEW_REQUIRED' };
  const audit = async (reason: string) => {
    await tx.auditLog.create({ data: { actorUserId: employeeUserId, action: 'EARLY_LEAVE_RETURN_REVIEW_REQUIRED', entityType: 'LeaveRequest', entityId: id, details: { reason, eventId: event.id, returnedAt: returnedAt.toISOString() } } });
  };
  // Protect the original interval (including the original debit month), not only the shortened tail.
  try { await assertAttendanceIntervalWritable(tx, leave.startAt, leave.endAt); }
  catch (e) { if (e instanceof ClosedMonthlyPeriodError) { await audit('CLOSED_PERIOD'); return { status: 'REVIEW_REQUIRED' }; } throw e; }
  const debit = leave.ledgerEntries.filter(e => e.entryType === 'APPROVED_USAGE');
  const plan = leave.approvedMinutes === null ? null : calculateEarlyReturn({ startAt: leave.startAt, endAt: leave.endAt, returnedAt, approvedMinutes: leave.approvedMinutes, schedule: leave.leaveScheduleSnapshot });
  const original = { eventId: event.id, returnedAt: returnedAt.toISOString(), originalEndAt: leave.endAt.toISOString(), originalApprovedMinutes: leave.approvedMinutes };
  const validDebit = leave.approvedMinutes === leave.requestedMinutes && debit.length === 1 && debit[0].employeeUserId === employeeUserId && debit[0].leaveTypeKey === leave.leaveTypeKey && debit[0].idempotencyKey === `usage:${id}` && debit[0].minutes === -(leave.approvedMinutes ?? 0) && !leave.ledgerEntries.some(e => e.entryType === 'USAGE_REVERSAL');
  const month = currentJalaliMonth(leave.startAt);
  const debitMonthMatches = validDebit && debit[0].jalaliYear === month.year && debit[0].jalaliMonth === month.month;
  const invalidate = async () => {
    const interval = { startsAt: { lt: leave.endAt }, endsAt: { gt: leave.startAt } };
    await tx.attendanceMonthlyPeriod.updateMany({ where: { ...interval, status: { in: ['OPEN', 'REOPENED'] } }, data: { calculatedAt: null, revision: { increment: 1 } } });
    await tx.attendanceMonthlyPeriod.updateMany({ where: { ...interval, status: { in: ['CALCULATING', 'PENDING_REVIEW'] } }, data: { status: 'REOPENED', calculatedAt: null, revision: { increment: 1 } } });
  };
  if (!plan || !validDebit || !debitMonthMatches) {
    const reason = !plan ? 'MISSING_OR_INVALID_SCHEDULE' : 'INVALID_LEDGER';
    await tx.leaveRequest.update({ where: { id }, data: { earlyReturn: { ...original, status: 'REVIEW_REQUIRED', reason } } });
    await audit(reason);
    await invalidate();
    return { status: 'REVIEW_REQUIRED' };
  }
  // Original usage remains intact; compensating credit is unique per request.
  if (plan.refundedMinutes > 0) await tx.leaveLedgerEntry.create({ data: {
    employeeUserId, leaveTypeKey: leave.leaveTypeKey, jalaliYear: debit[0].jalaliYear, jalaliMonth: debit[0].jalaliMonth,
    entryType: 'USAGE_REVERSAL', minutes: plan.refundedMinutes, idempotencyKey: `early-return:${id}`, leaveRequestId: id,
    createdByUserId: employeeUserId, note: 'برگشت مصرف‌نشده مرخصی پس از ثبت ورود معتبر',
  } });
  const evidence = { ...original, ...plan, status: 'APPLIED' };
  await tx.leaveRequest.update({ where: { id }, data: { endAt: returnedAt > leave.startAt ? returnedAt : leave.endAt, approvedMinutes: plan.usedMinutes,
    ...(plan.usedMinutes === 0 ? { status: 'CANCELLED' as const, cancelledAt: returnedAt } : {}), earlyReturn: evidence } });
  await tx.auditLog.create({ data: { actorUserId: employeeUserId, action: 'EARLY_LEAVE_RETURN_APPLIED', entityType: 'LeaveRequest', entityId: id, details: evidence } });
  await invalidate();
  return { status: 'APPLIED', ...plan };
}
