/* eslint-disable @typescript-eslint/no-require-imports -- standalone isolated database validation CLI */
// Uses ONLY temporary tables and a temporary function, in a transaction rolled back.
// No migration deployment; no queries against business tables.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const candidate = fs.readFileSync(path.join(__dirname,'../prisma/migrations/20261130050000_correction_exact_scope_guard/migration.sql'),'utf8');
async function verify(client) {
  await client.query('BEGIN');
  try {
    await client.query(`SET LOCAL search_path TO pg_temp, pg_catalog;
      SET LOCAL statement_timeout TO '15s';
      CREATE TEMP TABLE "AttendanceMonthlyPeriod" ("id" text PRIMARY KEY,"startsAt" timestamp NOT NULL,"endsAt" timestamp NOT NULL,"status" text NOT NULL) ON COMMIT DROP;
      CREATE TEMP TABLE "AttendanceRecord" ("id" text PRIMARY KEY,"workDate" date NOT NULL,"scheduledStartAt" timestamp,"scheduledEndAt" timestamp,"firstCheckInAt" timestamp,"lastCheckOutAt" timestamp) ON COMMIT DROP;
      CREATE TEMP TABLE "AttendanceEvent" ("attendanceRecordId" text,"occurredAt" timestamp) ON COMMIT DROP;
      CREATE TEMP TABLE "AttendanceAdjustment" ("id" text PRIMARY KEY,"attendanceRecordId" text NOT NULL,"status" text NOT NULL,"proposedOccurredAt" timestamp) ON COMMIT DROP;
      INSERT INTO "AttendanceMonthlyPeriod" VALUES ('p1','2026-10-22 20:30','2026-11-21 20:30','OPEN'),('p2','2026-11-21 20:30','2026-12-21 20:30','CLOSED'),('p3','2026-12-21 20:30','2027-01-20 20:30','OPEN');
      INSERT INTO "AttendanceRecord" VALUES ('r1','2026-11-10',NULL,NULL,NULL,NULL),('r2','2026-12-30',NULL,NULL,NULL,NULL),('r3','2026-11-30',NULL,NULL,NULL,NULL);
      INSERT INTO "AttendanceAdjustment" VALUES ('legacy','r1','PENDING','2026-11-30'),('oldapproved','r3','APPROVED','2026-11-30');`);
    // Explicit pg_temp qualification for function creation and trigger invocation.
    await client.query(candidate.replace(/^BEGIN;\s*/, '').replace(/\s*COMMIT;\s*$/, '').replaceAll('public.', 'pg_temp.').replaceAll('pg_catalog, public, pg_temp', 'pg_catalog, pg_temp'));
    async function denied(sql) {
      await client.query('SAVEPOINT candidate_case');
      let error;
      try { await client.query(sql); } catch (e) { error=e; }
      finally { await client.query('ROLLBACK TO SAVEPOINT candidate_case'); await client.query('RELEASE SAVEPOINT candidate_case'); }
      assert.equal(error?.code,'23514'); assert.match(error.message,/HR_MONTHLY_PERIOD_CLOSED/);
    }
    for (const zone of ['UTC','Asia/Tehran','America/New_York']) {
      await client.query(`SET LOCAL TIME ZONE '${zone}'`);
      await denied(`INSERT INTO "AttendanceAdjustment" VALUES ('bad','r1','PENDING','2026-11-21 20:30')`);
      await denied(`INSERT INTO "AttendanceAdjustment" VALUES ('bad','r1','APPROVED','2026-12-30')`); // envelope spans closed intermediate period
      await denied(`UPDATE "AttendanceAdjustment" SET "attendanceRecordId"='r2',"proposedOccurredAt"='2026-12-30' WHERE "id"='oldapproved'`);
      await denied(`UPDATE "AttendanceAdjustment" SET "status"='APPROVED' WHERE "id"='legacy'`);
    }
    await client.query(`UPDATE "AttendanceAdjustment" SET "status"='REJECTED' WHERE "id"='legacy'`);
    await client.query(`INSERT INTO "AttendanceAdjustment" VALUES ('ok','r1','PENDING','2026-11-15')`);
    await client.query(`INSERT INTO "AttendanceEvent" VALUES ('r1','2026-11-25')`);
    await denied(`UPDATE "AttendanceAdjustment" SET "status"='APPROVED' WHERE "id"='ok'`);
    const result=await client.query(`SELECT "status" FROM "AttendanceAdjustment" WHERE "id"='ok'`);
    assert.equal(result.rows[0].status,'PENDING');
    return 'PASS: 13 blocked mutations, permitted rejection and ordinary request; UTC/Tehran/New York; temporary fixtures only.';
  } finally { await client.query('ROLLBACK'); }
}
async function main(){
  require('dotenv/config');
  const {Client}=require('pg');
  if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL missing');
  const url=new URL(process.env.DATABASE_URL);url.searchParams.delete('schema');
  const client=new Client({connectionString:url.toString(),connectionTimeoutMillis:10000});
  try {await client.connect();process.stdout.write(await verify(client)+'\n');} finally {await client.end();}
}
if(require.main===module)main().catch(error=>{process.stderr.write(`Candidate validation failed (${error.code||'unknown'}): ${error.message}\n`);process.exitCode=1;});
module.exports={verify,candidate};
