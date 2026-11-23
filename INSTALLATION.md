# Sahand ERP — Monthly close guarded candidate

This package contains complete replacement files for changed paths, including
monthly holiday/night work and database-level period immutability triggers.

**Not production certified:** No PostgreSQL instance or full project dependencies
were available in the build container. Trigger SQL and integration tests MUST be
validated against a disposable database before applying to real payroll data.

1. Back up the database and project, use a disposable copy first.
2. Copy files preserving repository-relative paths (do not delete other files).
3. Run `npx prisma validate`, `npx prisma migrate status` and inspect migration
   `20261122140000_monthly_close_database_guards`.
4. On the disposable DB: `npx prisma migrate dev`, `npx prisma generate`,
   `npx tsc --noEmit`, and all project tests.
5. Test attendance writes, leave changes, holiday edits and shift updates both
   before and after close; test concurrent close and write; test reopen.
6. Only deploy after the database-level guard integration tests pass.
7. Only after successful tests, explicitly set `SAHAND_ENABLE_MONTHLY_CLOSE=true`
   on the server. Default is fail-closed.

The status endpoint checks for the presence of 18 guard triggers and refuses
close if missing. It does not guarantee their semantic correctness.

No DB or running project was modified by this package generation.
