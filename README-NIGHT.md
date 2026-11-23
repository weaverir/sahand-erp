# Sahand ERP night-work extension — REVIEW ONLY

Builds on v2, preserving holiday-work and holiday-overtime calculations.
Counts unique actual presence 22:00–06:00 Asia/Tehran after punch pairing/break removal, independently of ordinary work/holiday work/overtime. No payroll premium, no shift eligibility calculation, no monthly closing.

This archive contains the full v2 replacement set plus night-work modifications. Do NOT deploy yet. The v2 schema migration must be applied BEFORE the night-work migration in a disposable development database. Existing summaries receive nightWorkMinutes=0 and need explicit recalculation before use. Typecheck, integration tests, full regression suite, DB migrations, and write-lock audit are still outstanding.

Night-work minute totals include all employees regardless of shift category; statutory premium eligibility must be decided separately using employment/shift type. Day splitting uses the existing `holidayAttendance` calendar-day presence in the DB adapter; the name is historical and does not mean it only includes holidays.
