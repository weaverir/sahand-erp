/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS CLI for Node on Windows. */
// Read-only metadata report. No employee records, connection strings or SQL writes.
require('dotenv/config');
const { Client } = require('pg');
async function readGuardMetadata(client) {
  await client.query('BEGIN READ ONLY');
  try {
    const settings = await client.query("SELECT current_setting('TimeZone') AS timezone, current_setting('server_version') AS server_version, current_setting('transaction_read_only') AS read_only");
    const triggers = await client.query(`SELECT n.nspname AS schema, c.relname AS table, t.tgname AS trigger, t.tgenabled AS enabled,
      pg_get_triggerdef(t.oid, true) AS definition, pn.nspname AS function_schema, p.proname AS function_name, pg_get_functiondef(p.oid) AS function_definition
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
      WHERE NOT t.tgisinternal AND n.nspname=current_schema() AND c.relname IN ('AttendanceRecord','AttendanceEvent','AttendanceAdjustment','AttendanceMonthlyPeriod','MonthlyWorkSummary','ScheduledOvertimeDecision','LeaveRequest','LeaveLedgerEntry')
      ORDER BY c.relname,t.tgname`);
    const functions = await client.query(`SELECT n.nspname AS schema,p.proname AS name,pg_get_functiondef(p.oid) AS definition
      FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.prokind='f' AND p.proname LIKE 'sahand%'
      AND (p.proname ILIKE '%monthly%' OR p.proname ILIKE '%overtime%' OR p.proname ILIKE '%adjustment%' OR p.proname ILIKE '%attendance%') ORDER BY p.proname,p.oid`);
    const columns = await client.query(`SELECT table_name,column_name,data_type,udt_name,is_nullable FROM information_schema.columns
      WHERE table_schema=current_schema() AND table_name IN ('AttendanceRecord','AttendanceEvent','AttendanceAdjustment','AttendanceMonthlyPeriod','ScheduledOvertimeDecision','MonthlyWorkSummary') ORDER BY table_name,ordinal_position`);
    const migrations = await client.query(`SELECT migration_name,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS rolled_back FROM "_prisma_migrations" ORDER BY started_at,migration_name`);
    return { settings: settings.rows, triggers: triggers.rows, functions: functions.rows, columns: columns.rows, migrations: migrations.rows };
  } finally { await client.query('ROLLBACK'); }
}
async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing');
  // Prisma-specific URL parameters are not PostgreSQL connection parameters.
  const url = new URL(process.env.DATABASE_URL);
  const schema = url.searchParams.get('schema') || 'public';
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new Error('Unsupported schema name');
  url.searchParams.delete('schema');
  const client = new Client({connectionString:url.toString(),options:`-c search_path=${schema} -c default_transaction_read_only=on`,connectionTimeoutMillis:10000,statement_timeout:15000});
  try { await client.connect(); process.stdout.write(JSON.stringify(await readGuardMetadata(client),null,2)+'\n'); }
  finally { await client.end(); }
}
if (require.main === module) main().catch(error=>{process.stderr.write(`Guard metadata read failed (${error.code || 'unknown'}). No changes requested.\n`);process.exitCode=1;});
module.exports = {readGuardMetadata};
