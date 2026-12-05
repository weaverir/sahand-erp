import { Client } from 'pg';
import { inspect, localConnection } from '../modules/uat/preflight';

async function main() {
  const expected = process.argv[2];
  if (!expected || process.argv.length !== 3) throw new Error('Expected one database-name argument');
  const connectionString = localConnection(process.env.DATABASE_URL, expected);
  const client = new Client({connectionString, connectionTimeoutMillis:5000, application_name:'sahand-uat-preflight'});
  try {
    await client.connect();
    const report = await inspect(async (sql, values) => (await client.query(sql, values)).rows, expected);
    console.log(JSON.stringify(report,null,2));
  } finally { await client.end(); }
}
main().catch((error: unknown) => {
  // Avoid printing credentials, SQL data, error details or connection strings.
  const code = error && typeof error==='object' && 'code' in error && typeof error.code==='string' && /^[A-Z0-9_]{2,20}$/.test(error.code) ? error.code : 'CHECK_CONFIG_OR_QUERY';
  console.error(`UAT_PREFLIGHT_FAILED (${code}); no UAT result. Check local DATABASE_URL, schema, connection and query timeout.`);
  process.exitCode=1;
});
