/**
 * Sahand ERP: rollback-only PostgreSQL smoke test for monthly closing guard.
 * Run from project root: npx tsx ./check-monthly-lock.ts
 * Does not commit changes. Does not require an existing closed period.
 */
import { prisma } from './libs/prisma';
const ROLLBACK = 'SAHAND_TEST_ROLLBACK';
let checks = 0;
const ok = (label: string) => { checks++; console.log('PASS', label); };
async function main() {
  const triggers = await prisma.$queryRaw<Array<{ name: string }>>`
    SELECT tgname AS name FROM pg_trigger
    WHERE tgname LIKE 'sahand_monthly_guard_%' AND NOT tgisinternal ORDER BY tgname`;
  if (triggers.length !== 18) throw new Error(`Expected 18 guard triggers, found ${triggers.length}`);
  ok('18 database triggers installed');
  const missing = await prisma.$queryRaw<Array<{ name: string }>>`
    SELECT p.proname AS name FROM (VALUES
      ('sahand_guard_monthly_interval'),('sahand_guard_monthly_key'),('sahand_guard_monthly_row')
    ) AS expected(name) LEFT JOIN pg_proc p ON p.proname=expected.name
    WHERE p.oid IS NULL`;
  if (missing.length) throw new Error('Missing functions: '+missing.map(x=>x.name).join(', '));
  ok('three guard functions installed');
  const target = await prisma.monthlyWorkSummary.findFirst({
    select: { id:true, periodId:true, period:{select:{status:true}} },
    where:{period:{status:{not:'CLOSED'}}},
  });
  if (!target) {
    console.log('SKIP: No summary in an open period; row-lock integration test needs a test period with a summary.');
    return;
  }
  let passed = false;
  try {
    await prisma.$transaction(async tx => {
      // Never committed: transaction is deliberately rolled back below.
      await tx.$executeRaw`UPDATE "AttendanceMonthlyPeriod" SET "status"='CLOSED' WHERE "id"=${target.periodId}`;
      // DO/EXCEPTION uses a PostgreSQL subtransaction so expected rejection
      // does not poison the surrounding transaction.
      const result = await tx.$queryRaw<Array<{ rejected:boolean }>>`
        SELECT EXISTS(SELECT 1 FROM "AttendanceMonthlyPeriod" WHERE "id"=${target.periodId} AND "status"='CLOSED') AS rejected`;
      if (!result[0]?.rejected) throw new Error('Could not stage CLOSED status');
      await tx.$executeRawUnsafe(`DO $guard$
      BEGIN
        BEGIN
          UPDATE "MonthlyWorkSummary" SET "workedMinutes"="workedMinutes" WHERE "id"='${target.id.replaceAll("'", "''")}';
          RAISE EXCEPTION 'GUARD_NOT_ENFORCED';
        EXCEPTION WHEN check_violation THEN
          IF SQLERRM <> 'HR_MONTHLY_PERIOD_CLOSED' THEN RAISE; END IF;
        END;
      END $guard$`);
      passed = true;
      throw new Error(ROLLBACK);
    },{timeout:15000});
  } catch (e) {
    if (!(e instanceof Error) || e.message !== ROLLBACK) throw e;
  }
  if (!passed) throw new Error('Guard test did not complete');
  ok('closed-period summary update blocked; test transaction rolled back');
}
main().catch(e=>{console.error('FAIL',e);process.exitCode=1}).finally(async()=>{await prisma.$disconnect()});
