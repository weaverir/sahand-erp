/** Pure, conservative monthly close readiness policy.
 * No database writes or permission grants. Caller must independently authorize
 * HR and lock all relevant rows in the same transaction as final close.
 */
export type CloseSummary = {
  employeeUserId: string;
  unresolvedCount: number;
  calculationVersion: number;
  calculatedAt: Date | null;
};

export function assessMonthlyCloseReadiness(input: {
  status: string;
  periodRevision: number;
  calculatedAt: Date | null;
  expectedEmployeeUserIds: readonly string[];
  summaries: readonly CloseSummary[];
}): { ready: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (input.status !== 'PENDING_REVIEW') reasons.push('PERIOD_NOT_PENDING_REVIEW');
  if (!Number.isSafeInteger(input.periodRevision) || input.periodRevision < 1) reasons.push('INVALID_REVISION');
  const periodCalculatedAt = input.calculatedAt?.getTime();
  if (periodCalculatedAt === undefined || !Number.isFinite(periodCalculatedAt)) reasons.push('PERIOD_NOT_CALCULATED');
  const expected = new Set(input.expectedEmployeeUserIds);
  if (expected.size === 0 || expected.size !== input.expectedEmployeeUserIds.length || [...expected].some(id => !id)) reasons.push('INVALID_EMPLOYEE_SCOPE');
  const actual = new Set<string>();
  for (const summary of input.summaries) {
    if (!summary.employeeUserId || actual.has(summary.employeeUserId)) reasons.push('DUPLICATE_OR_INVALID_SUMMARY');
    actual.add(summary.employeeUserId);
    if (!Number.isSafeInteger(summary.unresolvedCount) || summary.unresolvedCount !== 0) reasons.push('UNRESOLVED_ISSUES');
    if (!Number.isSafeInteger(summary.calculationVersion) || summary.calculationVersion < 1) reasons.push('INVALID_CALCULATION_VERSION');
    const at = summary.calculatedAt?.getTime();
    if (at === undefined || !Number.isFinite(at)) reasons.push('SUMMARY_NOT_CALCULATED');
    else if (periodCalculatedAt !== undefined && Number.isFinite(periodCalculatedAt) && at < periodCalculatedAt) reasons.push('STALE_SUMMARY');
  }
  if (actual.size !== expected.size || [...expected].some(id => !actual.has(id)) || [...actual].some(id => !expected.has(id))) reasons.push('INCOMPLETE_EMPLOYEE_SCOPE');
  const unique = [...new Set(reasons)];
  return { ready: unique.length === 0, reasons: unique };
}
