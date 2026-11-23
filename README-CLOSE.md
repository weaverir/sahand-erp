# Sahand ERP monthly close — v5 review package

STATUS: REVIEW ONLY. DO NOT APPLY AS FINAL, DO NOT ENABLE MONTHLY CLOSE.

Adds a pure, conservative `assessMonthlyCloseReadiness` helper and seven tests. It validates exact employee identity coverage, unique summaries, unresolved issues, calculation timestamps, period revision and state. This is NOT a close API and does NOT make closing safe by itself.

Before activation: audit and transactionally guard every attendance, holiday, shift, leave and background mutation; guarantee locking for missing period rows; authorize HR; verify recalculation freshness and exact employee scope; implement atomic close/reopen with audit trail; run full TypeScript/integration/concurrency tests and Prisma migration in disposable database.

Previous v4 calculation changes are included unchanged. Never copy this entire package into production until these conditions are met.
