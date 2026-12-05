const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../modules/uat/preflight.ts');

function fixture(p, options={}) {
  const calls=[];
  const query=async (sql, params)=>{
    calls.push(sql);
    if (options.fail && sql===p.FREE_SQL) throw Error('query failed');
    if (sql.startsWith('SELECT current_database')) return [{db:'sahand_erp',ro:options.writable?'off':'on',isolation:'repeatable read',utc:'2026-12-05 06:00:00'}];
    if (sql===p.FREE_SQL) return [{finished:options.noStock?'0':'2',raw:'3'}];
    if (sql===p.GRANTS_SQL) return params[0].filter(k=>k!==options.missing).map(key=>({key,holders:'1'}));
    if (Object.values(p.COUNTS).includes(sql)) return [{n:options.invalid?'bad':'1'}];
    return [];
  };
  return {calls,query};
}
test('local URL allows only expected database and public schema, without leaking URL', async()=>{
  const p=await load();
  assert.equal(p.localConnection('postgresql://u:p@localhost:5432/sahand_erp?schema=public','sahand_erp'),'postgresql://u:p@localhost:5432/sahand_erp');
  for(const url of ['postgresql://remote/sahand_erp','postgresql://localhost/other','postgresql://localhost/sahand_erp?schema=secret','postgresql://localhost/sahand_erp?host=remote']) assert.throws(()=>p.localConnection(url,'sahand_erp'));
});
test('read only snapshot, static selects, rollback and no UAT pass claim',async()=>{
  const p=await load(); const f=fixture(p); const r=await p.inspect(f.query,'sahand_erp');
  assert.equal(f.calls[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'); assert.equal(f.calls.at(-1),'ROLLBACK');
  assert.ok(f.calls.slice(1,-1).every(s=>/^(SET LOCAL|SELECT|WITH)/.test(s)));
  assert.equal(r.result,'PREFLIGHT_ONLY_NOT_UAT_PASS'); assert.equal(r.environmentVerifiedAsDevelopment,false); assert.equal(r.permissions.effectivePermissionsVerified,false);
  assert.ok(r.scenarios.every(s=>s.status==='CANDIDATE_ONLY'));
});
test('empty finished stock and missing registration are distinct preliminary blockers',async()=>{
  const p=await load(); const f=fixture(p,{noStock:true,missing:'accounting.sales_settlement.view'}); const r=await p.inspect(f.query,'sahand_erp');
  assert.equal(r.scenarios[0].status,'CHECK_BLOCKERS'); assert.deepEqual(r.scenarios[0].zero,['freeFinishedCandidates']);
  assert.ok(r.permissions.missingRegistration.includes('accounting.sales_settlement.view'));
  assert.equal(r.scenarios[3].status,'CANDIDATE_ONLY');
});
test('wrong transaction mode rejects before aggregate reads',async()=>{
  const p=await load();const f=fixture(p,{writable:true});await assert.rejects(p.inspect(f.query,'sahand_erp'));
  assert.equal(f.calls.at(-1),'ROLLBACK');assert.ok(!f.calls.includes(p.COUNTS.customers));
});
test('query failure and malformed counts fail closed and roll back',async()=>{
  const p=await load();for(const options of [{fail:true},{invalid:true}]){const f=fixture(p,options);await assert.rejects(p.inspect(f.query,'sahand_erp'));assert.equal(f.calls.at(-1),'ROLLBACK');}
});
test('stock candidates deduct active reservations and exclude ambiguous batches and measured units',async()=>{
  const p=await load();assert.match(p.FREE_SQL,/sum\(r\.quantity\)/);assert.match(p.FREE_SQL,/r\."isActive"/);assert.match(p.FREE_SQL,/r\."batchId" IS NULL/);assert.match(p.FREE_SQL,/a\."qualityStatus"='APPROVED'/);assert.match(p.FREE_SQL,/i\."baseUnit" IN \('PIECE','BOX','ROLL','SET'\)/);
});
