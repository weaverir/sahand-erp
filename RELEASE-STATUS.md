# Sahand ERP — HR monthly release candidate

This is a tested-source review package, **not a safe final production deployment**.

Includes full replacement files for holiday overtime, night work, monthly summaries, Prisma migrations, UI and an HR-only `review` transition.

The `close` and `reopen` actions explicitly return HTTP 409 until every attendance/shift/leave/holiday mutation is transactionally guarded. Enabling them without that audit would falsely promise immutability.

No production database was accessed. Run migrations on a backup/disposable DB first. All changes are complete-file replacements, not patch snippets.
