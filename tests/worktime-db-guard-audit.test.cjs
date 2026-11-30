const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../scripts/worktime-db-guard-audit.cjs'),'utf8');
function load(){const mod={exports:{}};const requireMock=name=>{if(name==='dotenv/config')return {};if(name==='pg')return {Client:class{}};throw Error(name);};new Function('require','module',source)(requireMock,mod);return mod.exports;}
test('catalog audit only uses read-only transaction, selects metadata, never employee rows or credentials',async()=>{
 const queries=[];const r=await load().readGuardMetadata({query:async sql=>{queries.push(sql);return{rows:[]};}});
 assert.deepEqual(Object.keys(r),['settings','triggers','functions','columns','migrations']);assert.equal(queries[0],'BEGIN READ ONLY');assert.equal(queries.at(-1),'ROLLBACK');assert.equal(queries.length,7);
 for(const q of queries.slice(1,-1))assert.match(q,/^SELECT\b/);assert.match(queries[2],/FROM pg_trigger/);assert.match(queries[3],/FROM pg_proc/);assert.match(queries[4],/FROM information_schema.columns/);assert.match(queries[5],/FROM "_prisma_migrations"/);
});
test('catalog audit rolls back even if metadata read fails',async()=>{
 const queries=[];await assert.rejects(load().readGuardMetadata({query:async sql=>{queries.push(sql);if(sql.startsWith('SELECT'))throw Error('injected failure');return{rows:[]};}}),/injected failure/);assert.deepEqual(queries.map(q=>q.split(' ')[0]),['BEGIN','SELECT','ROLLBACK']);
});

test('single regression command covers both suites, does not install or migrate, and reports failure',()=>{
 const {runStages,stages}=require('../scripts/test-worktime.cjs');const calls=[];
 assert.equal(runStages((command,args,options)=>{calls.push({command,args,options});return{status:calls.length===2?1:0};}),1);
 assert.equal(calls.length,4);assert.equal(stages[2][1].includes('tests/monthly-work-unified-preview.test.ts'),true);assert.equal(stages[3][1].includes('tests/worktime-db-guard-audit.test.cjs'),true);
 for(const c of calls){assert.equal(c.command,process.execPath);assert.equal(c.options.stdio,'inherit');assert.ok(!c.args.some(a=>['install','migrate','reset','seed','build'].includes(a)));}
});
