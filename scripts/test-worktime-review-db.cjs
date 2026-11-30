/* eslint-disable @typescript-eslint/no-require-imports -- isolated PostgreSQL CLI */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,'../prisma/migrations',name,'migration.sql'),'utf8');
const old=read('20261129080000_scheduled_overtime_decisions');
const history=read('20261130060000_scheduled_overtime_history');
const snapshot=read('20261130060100_monthly_work_review_snapshot');
const zero=read('20261130071000_scheduled_overtime_zero_capacity');
const finalRelease=read('20261130083000_monthly_work_final_release');
const temp=sql=>sql.replace(/^BEGIN;\s*/,'').replace(/\s*COMMIT;\s*$/,'').replaceAll('public.','pg_temp.').replaceAll('pg_catalog, public, pg_temp','pg_catalog, pg_temp').replaceAll('CREATE TABLE "ScheduledOvertimeDecision"','CREATE TEMP TABLE "ScheduledOvertimeDecision"').replaceAll('CREATE TABLE "MonthlyWorkReviewSnapshot"','CREATE TEMP TABLE "MonthlyWorkReviewSnapshot"');
async function verify(client){
 await client.query('BEGIN');
 try{
  await client.query(`SET LOCAL search_path TO pg_temp,pg_catalog; SET LOCAL statement_timeout TO '15s';
   CREATE TEMP TABLE "User" (id text PRIMARY KEY) ON COMMIT DROP;
   CREATE TEMP TABLE "AttendanceMonthlyPeriod" (id text PRIMARY KEY,"startsAt" timestamp NOT NULL,"endsAt" timestamp NOT NULL,status text NOT NULL,revision integer NOT NULL) ON COMMIT DROP;
   INSERT INTO "User" VALUES ('u'),('hr'),('other');
   INSERT INTO "AttendanceMonthlyPeriod" VALUES ('p','2024-11-20 20:30','2024-12-20 20:30','OPEN',1),('other','2024-11-20 20:30','2024-12-20 20:30','OPEN',2);`);
  await client.query(temp(old).replaceAll('sahand_guard_scheduled_overtime_decision()','pg_temp.sahand_guard_scheduled_overtime_decision()').replaceAll('sahand_guard_unintegrated_scheduled_overtime()','pg_temp.sahand_guard_unintegrated_scheduled_overtime()'));
  const insert=(values={})=>{const b={id:'d',periodId:'p',employeeUserId:'u',workDate:'2024-11-26',reviewerUserId:'hr',periodRevision:1,evidenceKey:'a'.repeat(64),schemaVersion:1,status:'PARTIALLY_APPROVED',compensatedMilliseconds:1800000,candidateMilliseconds:3600000,excludedMilliseconds:0,approvedMinutes:30,rejectedMilliseconds:1800000,reason:'valid decision',decidedAt:'2024-12-22 00:00:00',...values};return client.query(`INSERT INTO "ScheduledOvertimeDecision" (${Object.keys(b).map(k=>`"${k}"`).join(',')}) VALUES (${Object.keys(b).map((_,i)=>`$${i+1}`).join(',')})`,Object.values(b));};
  // Install migration over real legacy fixture rows, not just an empty table.
  await insert();await client.query(temp(history));await client.query(temp(snapshot));
  let blocked=0;
  async function deny(fn,pattern){await client.query('SAVEPOINT s');let error;try{await fn();}catch(e){error=e;}finally{await client.query('ROLLBACK TO SAVEPOINT s');await client.query('RELEASE SAVEPOINT s');}assert.equal(error?.code,'23514',error?.message);if(pattern)assert.match(error.message,pattern);blocked++;}
  await client.query(`UPDATE "AttendanceMonthlyPeriod" SET revision=2 WHERE id='p'`);
  const next={id:'d2',periodRevision:2,evidenceKey:'b'.repeat(64),previousDecisionId:'d'};
  await deny(()=>insert({...next,previousDecisionId:null}),/HISTORY_CONFLICT/);
  await deny(()=>insert({...next,previousDecisionId:'missing'}),/HISTORY_CONFLICT/);
  await deny(()=>insert({...next,evidenceKey:'a'.repeat(64)}),/HISTORY_CONFLICT/);
  await deny(()=>insert({...next,periodId:'other'}),/HISTORY_CONFLICT/);
  await insert(next);
  await deny(()=>client.query(`UPDATE "ScheduledOvertimeDecision" SET reason='tampered' WHERE id='d'`),/IMMUTABLE/);
  await deny(()=>client.query(`DELETE FROM "ScheduledOvertimeDecision" WHERE id='d2'`),/IMMUTABLE/);
  await deny(()=>client.query(`UPDATE "AttendanceMonthlyPeriod" SET status='CLOSED' WHERE id='p'`),/NOT_INTEGRATED/);
  await client.query(`UPDATE "AttendanceMonthlyPeriod" SET revision=3 WHERE id='p'`);
  await deny(()=>insert({...next,id:'d3',periodRevision:3,evidenceKey:'c'.repeat(64)}),/HISTORY_CONFLICT/);
  const row=await client.query(`SELECT id,"previousDecisionId","approvedMinutes" FROM "ScheduledOvertimeDecision" ORDER BY "periodRevision"`);assert.deepEqual(row.rows,[{id:'d',previousDecisionId:null,approvedMinutes:30},{id:'d2',previousDecisionId:'d',approvedMinutes:30}]);
  const payload={periodId:'p',employeeUserId:'u',periodRevision:3,schemaVersion:1,reviewOnly:true,payrollIntegrated:false,candidate:{blockers:[]}};
  const save=(values={})=>{const b={id:'s',periodId:'p',employeeUserId:'u',reviewerUserId:'hr',periodRevision:3,evidenceKey:'c'.repeat(64),payload:JSON.stringify(payload),calculatedAt:'2024-12-22 00:00:00',...values};return client.query(`INSERT INTO "MonthlyWorkReviewSnapshot" (${Object.keys(b).map(k=>`"${k}"`).join(',')}) VALUES (${Object.keys(b).map((_,i)=>`$${i+1}`).join(',')})`,Object.values(b));};
  await deny(()=>save({periodRevision:2}),/PERIOD_CONFLICT/);await deny(()=>save({reviewerUserId:'u'}));await deny(()=>save({payload:JSON.stringify({...payload,candidate:{blockers:['ISSUE']}})}));await deny(()=>save({payload:'{}'}));await deny(()=>save({calculatedAt:'2024-12-20 00:00:00'}),/PERIOD_CONFLICT/);
  await save();await deny(()=>client.query(`UPDATE "MonthlyWorkReviewSnapshot" SET "evidenceKey"='tampered'`),/IMMUTABLE/);await deny(()=>client.query(`DELETE FROM "MonthlyWorkReviewSnapshot"`),/IMMUTABLE/);
  assert.equal((await client.query(`SELECT count(*)::int AS n FROM "MonthlyWorkReviewSnapshot"`)).rows[0].n,1);
  await client.query(temp(zero));
  const retire={...next,id:'d3',previousDecisionId:'d2',periodRevision:3,evidenceKey:'c'.repeat(64),candidateMilliseconds:0,approvedMinutes:0,rejectedMilliseconds:0,status:'REJECTED'};
  await deny(()=>insert({...retire,approvedMinutes:1}));await deny(()=>insert({...retire,status:'APPROVED'}));await deny(()=>insert({...retire,id:'root',workDate:'2024-11-27',previousDecisionId:null}));
  await insert(retire);await deny(()=>client.query(`DELETE FROM "ScheduledOvertimeDecision" WHERE id='d3'`),/IMMUTABLE/);
  assert.deepEqual((await client.query(`SELECT "approvedMinutes" FROM "ScheduledOvertimeDecision" ORDER BY "periodRevision"`)).rows.map(r=>r.approvedMinutes),[30,30,0]);
  await client.query(`CREATE TEMP TABLE "EmployeeProfile" ("userId" text PRIMARY KEY,"hireDate" date NOT NULL,"terminationDate" date) ON COMMIT DROP;
    INSERT INTO "EmployeeProfile" VALUES ('u','2024-01-01',NULL),('other','2023-01-01','2024-11-20');
    CREATE TEMP TABLE "AuditLog" (id text PRIMARY KEY,"actorUserId" text,"action" text NOT NULL,"entityType" text NOT NULL,"entityId" text,"details" jsonb,"createdAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP) ON COMMIT DROP;`);
  await client.query(temp(finalRelease).replaceAll('pg_catalog,public,pg_temp','pg_catalog,pg_temp'));
  const entry={employeeUserId:'u',snapshotId:'s',evidenceKey:'c'.repeat(64)};
  const basis={schemaVersion:1,periodId:'p',revision:3,entries:[entry]};
  const details={basis,evidenceKey:'d'.repeat(64),sequence:1,previousReleaseId:null,worktimeFinalized:true,sourceLocked:false,payrollIntegrated:false};
  const release=(d=details,id='release',actor='hr')=>client.query(`INSERT INTO "AuditLog" (id,"actorUserId","action","entityType","entityId","details") VALUES ($1,$2,'MONTHLY_WORK_FINAL_RELEASE_V1','AttendanceMonthlyPeriod','p',$3::jsonb)`,[id,actor,JSON.stringify(d)]);
  await deny(()=>release({...details,sourceLocked:true}),/INVALID/);
  await deny(()=>release({...details,basis:{...basis,revision:2}}),/PERIOD_CONFLICT/);
  await deny(()=>release({...details,sequence:2}),/HISTORY_CONFLICT/);
  await deny(()=>release({...details,previousReleaseId:'missing'}),/HISTORY_CONFLICT/);
  await deny(()=>release({...details,basis:{...basis,entries:[]}}),/INVALID/);
  await deny(()=>release({...details,basis:{...basis,entries:[entry,entry]}}),/INVALID/);
  await deny(()=>release({...details,basis:{...basis,entries:[{...entry,evidenceKey:'e'.repeat(64)}]}}),/ROSTER_CONFLICT/);
  await deny(()=>release({...details,basis:{...basis,entries:[{...entry,snapshotId:'missing'}]}}),/ROSTER_CONFLICT/);
  await deny(()=>release(details,'release',null),/INVALID/);
  await client.query(`INSERT INTO "EmployeeProfile" VALUES ('hr','2024-01-01',NULL)`);
  await deny(()=>release(),/ROSTER_CONFLICT/);
  await client.query(`DELETE FROM "EmployeeProfile" WHERE "userId"='hr'`);
  await release();
  await deny(()=>client.query(`UPDATE "AuditLog" SET "entityId"='other' WHERE id='release'`),/IMMUTABLE/);
  await deny(()=>client.query(`DELETE FROM "AuditLog" WHERE id='release'`),/IMMUTABLE/);
  await deny(()=>release({...details,sequence:2},'release2'),/HISTORY_CONFLICT/);
  await release({...details,sequence:2,previousReleaseId:'release',evidenceKey:'e'.repeat(64)},'release2');
  await client.query(`INSERT INTO "AuditLog" (id,"action","entityType") VALUES ('ordinary','OTHER','Other')`);
  await deny(()=>client.query(`UPDATE "AuditLog" SET "action"='MONTHLY_WORK_FINAL_RELEASE_V1' WHERE id='ordinary'`),/IMMUTABLE/);
  await client.query(`UPDATE "AuditLog" SET "action"='OTHER_UPDATED' WHERE id='ordinary'; DELETE FROM "AuditLog" WHERE id='ordinary';`);
  assert.equal((await client.query(`SELECT count(*)::int AS n FROM "AuditLog"`)).rows[0].n,2);
  return `PASS: ${blocked} denied operations; immutable decision and review history, complete final worktime release; temporary fixtures only.`;
 }finally{await client.query('ROLLBACK');}
}
async function main(){require('dotenv/config');const {Client}=require('pg');if(!process.env.DATABASE_URL)throw Error('DATABASE_URL missing');const url=new URL(process.env.DATABASE_URL);url.searchParams.delete('schema');const c=new Client({connectionString:url.toString(),connectionTimeoutMillis:10000});try{await c.connect();process.stdout.write(await verify(c)+'\n');}finally{await c.end();}}
if(require.main===module)main().catch(e=>{process.stderr.write(`Review snapshot candidate failed (${e.code||'unknown'}): ${e.message}\n`);process.exitCode=1;});
module.exports={verify};
