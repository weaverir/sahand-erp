/* eslint-disable @typescript-eslint/no-require-imports -- isolated PostgreSQL CLI */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=fs.readFileSync(path.join(__dirname,'../prisma/migrations/20261130050100_special_overtime_decisions/migration.sql'),'utf8');
const zero=fs.readFileSync(path.join(__dirname,'../prisma/migrations/20261130071100_special_overtime_zero_capacity/migration.sql'),'utf8');
const carry=fs.readFileSync(path.join(__dirname,'../prisma/migrations/20261130074000_cross_period_overtime_decisions/migration.sql'),'utf8');
async function verify(client){
 await client.query('BEGIN');
 try{
  await client.query(`SET LOCAL search_path TO pg_temp,pg_catalog; SET LOCAL statement_timeout TO '15s';
  CREATE TEMP TABLE "User" (id text PRIMARY KEY) ON COMMIT DROP;
  CREATE TEMP TABLE "EmployeeAssignment" (id text PRIMARY KEY,"userId" text NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE "AttendanceRecord" (id text PRIMARY KEY,"employeeAssignmentId" text NOT NULL,"workDate" date NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE "AttendanceMonthlyPeriod" (id text PRIMARY KEY,"startsAt" timestamp NOT NULL,"endsAt" timestamp NOT NULL,status text NOT NULL,revision integer NOT NULL) ON COMMIT DROP;
  INSERT INTO "User" VALUES ('u'),('hr'),('other'); INSERT INTO "EmployeeAssignment" VALUES ('a','u'); INSERT INTO "AttendanceRecord" VALUES ('r','a','2026-11-26');
  INSERT INTO "AttendanceMonthlyPeriod" VALUES ('p','2026-11-21 20:30','2026-12-21 20:30','OPEN',1);`);
  // Temp clone of actual migration. Explicit qualification keeps real schema untouched.
  const sql=source.replace(/^BEGIN;\s*/,'').replace(/\s*COMMIT;\s*$/,'').replaceAll('public.','pg_temp.').replaceAll('pg_catalog, public, pg_temp','pg_catalog, pg_temp').replaceAll('CREATE TABLE "SpecialOvertimeDecision"','CREATE TEMP TABLE "SpecialOvertimeDecision"').replaceAll('sahand_guard_special_overtime_decision()','pg_temp.sahand_guard_special_overtime_decision()').replaceAll('sahand_guard_unintegrated_special_overtime()','pg_temp.sahand_guard_unintegrated_special_overtime()');
  await client.query(sql);
  const insert=(values={})=>{const b={id:'d',periodId:'p',employeeUserId:'u',recordId:'r',workDate:'2026-11-26',civilDate:'2026-11-27',reviewerUserId:'hr',periodRevision:1,evidenceKey:'a'.repeat(64),dayKind:'FRIDAY',selectedIntervals:JSON.stringify([{startAt:'2026-11-27T00:00:00.000Z',endAt:'2026-11-27T01:00:00.000Z'}]),candidateMilliseconds:7200000,selectedMilliseconds:3600000,selectedNetMilliseconds:3600000,selectedNightNetMilliseconds:3600000,reason:'valid decision',decidedAt:'2026-11-30 00:00:00',...values};return client.query(`INSERT INTO "SpecialOvertimeDecision" (${Object.keys(b).map(k=>`"${k}"`).join(',')}) VALUES (${Object.keys(b).map((_,i)=>`$${i+1}`).join(',')})`,Object.values(b));};
  let blocked=0;
  async function deny(fn,expected){await client.query('SAVEPOINT s');let error;try{await fn();}catch(e){error=e;}finally{await client.query('ROLLBACK TO SAVEPOINT s');await client.query('RELEASE SAVEPOINT s');}assert.equal(error?.code,'23514');if(expected)assert.match(error.message,expected);blocked++;}
  for(const zone of ['UTC','Asia/Tehran','America/New_York']){await client.query(`SET LOCAL TIME ZONE '${zone}'`);await deny(()=>insert({civilDate:'2026-12-22'}),/SPECIAL_OVERTIME_PERIOD_CONFLICT/);await deny(()=>insert({employeeUserId:'other'}),/SPECIAL_OVERTIME_RECORD_CONFLICT/);await deny(()=>insert({periodRevision:2}),/SPECIAL_OVERTIME_PERIOD_CONFLICT/);}
  await deny(()=>insert({selectedMilliseconds:8000000}));await deny(()=>insert({reviewerUserId:'u'}));await deny(()=>insert({selectedNightNetMilliseconds:3700000}));
  await insert();await deny(()=>client.query(`UPDATE "SpecialOvertimeDecision" SET reason='tampered'`),/SPECIAL_OVERTIME_IMMUTABLE/);await deny(()=>client.query(`DELETE FROM "SpecialOvertimeDecision"`),/SPECIAL_OVERTIME_IMMUTABLE/);await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET status='CLOSED'`),/SPECIAL_OVERTIME_NOT_INTEGRATED/);await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET status='PENDING_REVIEW'`),/SPECIAL_OVERTIME_NOT_INTEGRATED/);await client.query(`UPDATE "AttendanceMonthlyPeriod" SET revision=2`);await deny(()=>insert({id:'repeat',periodRevision:2}),/SPECIAL_OVERTIME_DUPLICATE_OR_SCOPE/);
  await insert({id:'new',periodRevision:2,evidenceKey:'b'.repeat(64),selectedIntervals:'[]',selectedMilliseconds:0,selectedNetMilliseconds:0,selectedNightNetMilliseconds:0});const count=await client.query(`SELECT count(*)::int AS n FROM "SpecialOvertimeDecision"`);assert.equal(count.rows[0].n,2);
  await client.query(zero.replace(/^BEGIN;\s*/,'').replace(/\s*COMMIT;\s*$/,'').replaceAll('public.','pg_temp.').replaceAll('pg_catalog, public, pg_temp','pg_catalog, pg_temp'));
  await client.query(`UPDATE "AttendanceMonthlyPeriod" SET revision=3`);
  const retire={id:'retired',periodRevision:3,evidenceKey:'c'.repeat(64),candidateMilliseconds:0,selectedIntervals:'[]',selectedMilliseconds:0,selectedNetMilliseconds:0,selectedNightNetMilliseconds:0};
  await deny(()=>insert({...retire,civilDate:'2026-11-28'}),/SPECIAL_OVERTIME_ZERO_WITHOUT_HISTORY/);
  await deny(()=>insert({...retire,selectedMilliseconds:1}));await deny(()=>insert({...retire,selectedIntervals:'[{}]'}));
  await insert(retire);await deny(()=>client.query(`DELETE FROM "SpecialOvertimeDecision" WHERE id='retired'`),/IMMUTABLE/);
  assert.deepEqual((await client.query(`SELECT "selectedMilliseconds" FROM "SpecialOvertimeDecision" ORDER BY "periodRevision"`)).rows.map(r=>r.selectedMilliseconds),[3600000,0,0]);
  await client.query(carry.replace(/^BEGIN;\s*/,'').replace(/\s*COMMIT;\s*$/,'').replaceAll('public.','pg_temp.').replaceAll('pg_catalog, public, pg_temp','pg_catalog, pg_temp'));
  await client.query(`INSERT INTO "AttendanceRecord" VALUES ('carry','a','2026-12-21'); INSERT INTO "AttendanceMonthlyPeriod" VALUES ('next','2026-12-21 20:30','2027-01-20 20:30','OPEN',1);`);
  const c={id:'carry-decision',periodId:'next',recordId:'carry',workDate:'2026-12-21',civilDate:'2026-12-22',dayKind:'REGULAR',selectedIntervals:JSON.stringify([{startAt:'2026-12-22T01:00:00.000Z',endAt:'2026-12-22T02:00:00.000Z'}]),evidenceKey:'d'.repeat(64)};
  for(const zone of ['UTC','Asia/Tehran','America/New_York']){
    await client.query(`SET LOCAL TIME ZONE '${zone}'`);
    await deny(()=>insert({...c,periodId:'p',civilDate:'2026-12-21',periodRevision:3}),/SPECIAL_OVERTIME_PERIOD_CONFLICT/);
    await deny(()=>insert({...c,civilDate:'2027-01-21'}),/SPECIAL_OVERTIME_PERIOD_CONFLICT/);
  }
  await client.query(`INSERT INTO "AttendanceRecord" VALUES ('far','a','2026-10-01')`);
  await deny(()=>insert({...c,recordId:'far',workDate:'2026-10-01'}),/SPECIAL_OVERTIME_ORIGIN_CONFLICT/);
  // A closed source without any decisions is tested on a disjoint fixture.
  await client.query(`INSERT INTO "AttendanceMonthlyPeriod" VALUES ('closed-origin','2027-01-20 20:30','2027-02-19 20:30','CLOSED',1),('future','2027-02-19 20:30','2027-03-20 20:30','OPEN',1); INSERT INTO "AttendanceRecord" VALUES ('closed-record','a','2027-02-19')`);
  await deny(()=>insert({...c,id:'closed-decision',periodId:'future',recordId:'closed-record',workDate:'2027-02-19',civilDate:'2027-02-20'}),/SPECIAL_OVERTIME_ORIGIN_CONFLICT/);
  await insert(c);
  await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET status='CLOSED' WHERE id='next'`),/SPECIAL_OVERTIME_NOT_INTEGRATED/);
  await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET "endsAt"="endsAt"+interval '1 day' WHERE id='p'`),/SPECIAL_OVERTIME_NOT_INTEGRATED/);
  await deny(()=>client.query(`DELETE FROM "SpecialOvertimeDecision" WHERE id='carry-decision'`),/IMMUTABLE/);
  assert.equal((await client.query(`SELECT "periodId" FROM "SpecialOvertimeDecision" WHERE id='carry-decision'`)).rows[0].periodId,'next');
  await client.query(`INSERT INTO "AttendanceMonthlyPeriod" VALUES ('origin-only','2027-03-20 20:30','2027-04-20 20:30','OPEN',1),('dest-only','2027-04-20 20:30','2027-05-21 20:30','OPEN',1); INSERT INTO "AttendanceRecord" VALUES ('carry-only','a','2027-04-20')`);
  await insert({...c,id:'carry-only-decision',periodId:'dest-only',recordId:'carry-only',workDate:'2027-04-20',civilDate:'2027-04-21'});
  await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET status='CLOSED' WHERE id='origin-only'`),/SPECIAL_OVERTIME_NOT_INTEGRATED/);
  await deny(()=>client.query(`DELETE FROM "AttendanceMonthlyPeriod" WHERE id='origin-only'`),/SPECIAL_OVERTIME_ORIGIN_IN_USE/);
  return `PASS: ${blocked} prohibited mutations; immutable history, zero capacity and cross-period decision; temporary fixtures only.`;
 }finally{await client.query('ROLLBACK');}
}
async function main(){require('dotenv/config');const {Client}=require('pg');if(!process.env.DATABASE_URL)throw Error('DATABASE_URL missing');const url=new URL(process.env.DATABASE_URL);url.searchParams.delete('schema');const c=new Client({connectionString:url.toString(),connectionTimeoutMillis:10000});try{await c.connect();process.stdout.write(await verify(c)+'\n');}finally{await c.end();}}
if(require.main===module)main().catch(e=>{process.stderr.write(`Special overtime candidate failed (${e.code||'unknown'}): ${e.message}\n`);process.exitCode=1;});
module.exports={verify};
