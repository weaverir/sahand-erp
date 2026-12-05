const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root,f),'utf8');
function loader(mocks={}) {
  const cache = new Map();
  function load(f) {
    const absolute = path.resolve(root,f);
    if(cache.has(absolute)) return cache.get(absolute).exports;
    const m={exports:{}}; cache.set(absolute,m);
    const result=ts.transpileModule(fs.readFileSync(absolute,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
    assert.deepEqual(result.diagnostics.filter(d=>d.category===1),[]);
    new Function('require','module','exports',result.outputText)(id=>{
      if(Object.hasOwn(mocks,id)) return mocks[id];
      if(id==='server-only') return {};
      if(id.startsWith('node:')) return require(id);
      const base=id.startsWith('@/')?path.join(root,id.slice(2)):path.resolve(path.dirname(absolute),id);
      return load(base.endsWith('.ts')?base:base+'.ts');
    },m,m.exports); return m.exports;
  }
  return load;
}
const policy=loader()('modules/production/operation-standard-policy.ts');
const draft={machineId:'machine_12345',routingStepId:'routing_12345',outputUnit:'PIECE',goodPerHour:'900',minGoodPerHour:'600',maxGoodPerHour:'1200',notes:'test'};
test('range accepts ordered decimal rates and equal bounds, normalizes exact decimals',()=>{
  assert.deepEqual(policy.parseCapacityRange('1.0001','1.0002','1.0003'),{minGoodPerHour:'1.0001',goodPerHour:'1.0002',maxGoodPerHour:'1.0003'});
  assert.deepEqual(policy.parseCapacityRange('5.0000','5','5.0'),{minGoodPerHour:'5',goodPerHour:'5',maxGoodPerHour:'5'});
});
test('range rejects reversed, partial, null, zero, negative, nonfinite and excessive precision values',()=>{
  for(const a of [['901','900','1200'],['600','900','899'],[undefined,'900','1200'],['600','900',undefined],[null,'900','1200'],['0','900','1200'],['-1','900','1200'],['NaN','900','1200'],['0.00001','900','1200'],['1','900','100000000'],[1,'900','1200']]) assert.throws(()=>policy.parseCapacityRange(...a));
});
test('draft has explicit bounds and strict body; legacy parser remains readable',()=>{
  assert.deepEqual(policy.parseStandardDraft(draft),draft);
  const {minGoodPerHour,maxGoodPerHour,...legacy}=draft; assert.deepEqual(policy.parseStandardDraft(legacy),legacy);
  assert.throws(()=>policy.parseStandardDraft({...legacy,minGoodPerHour}));
  assert.throws(()=>policy.parseStandardDraft({...legacy,maxGoodPerHour}));
  assert.throws(()=>policy.parseStandardDraft({...draft,actor:'fake'}));
});
test('capacity band is descriptive and never fabricates missing history',()=>{
  for(const [a,expected] of [[0,'BELOW'],[599.99,'BELOW'],[600,'WITHIN'],[1200,'WITHIN'],[1200.01,'ABOVE'],[null,null],[NaN,null],[-1,null]]) assert.equal(policy.capacityBand(a,'600','1200'),expected);
  assert.equal(policy.capacityBand(900,null,null),null);
  assert.equal(policy.capacityBand(900,'1200','600'),null);
});
function serviceHarness({unit='PIECE',machineStatus='ACTIVE',stepStatus='APPROVED'}={}) {
  const calls=[],writes=[];const tx={productionMachine:{findUnique:async()=>({id:draft.machineId,code:'M',workCenterCode:'C',status:machineStatus})},routingStep:{findUnique:async()=>({id:draft.routingStepId,workCenterCode:'C',outputUnit:unit,routingVersion:{status:stepStatus}})},productionOperationStandard:{findFirst:async()=>({version:2}),create:async({data})=>{writes.push(data);return {id:'new',version:data.version,status:'DRAFT'};}},auditLog:{create:async({data})=>writes.push(data)}};
  const prisma={$transaction:async(fn,o)=>{calls.push(o);return fn(tx);}};
  const service=loader({'@/libs/prisma':{prisma}})('modules/production/operation-standard-service.ts');return {service,calls,writes};
}
test('actual create service saves only new draft version and audits range, preserving independent approval',async()=>{
  const h=serviceHarness();const result=await h.service.createOperationStandard(draft,'creator');assert.equal(result.version,3);assert.equal(h.calls[0].isolationLevel,'Serializable');assert.equal(h.writes[0].minGoodPerHour,'600');assert.equal(h.writes[0].maxGoodPerHour,'1200');assert.equal(h.writes[0].status,undefined);assert.equal(h.writes[0].createdByUserId,'creator');assert.equal(h.writes[1].details.minGoodPerHour,'600');assert.equal(h.writes[1].details.maxGoodPerHour,'1200');
});
test('new API drafts require both bounds before transaction; inconsistent unit or resource causes no writes',async()=>{
  const h=serviceHarness();const legacy={...draft};delete legacy.minGoodPerHour;delete legacy.maxGoodPerHour;await assert.rejects(h.service.createOperationStandard(legacy,'creator'),{statusCode:400});assert.equal(h.calls.length,0);assert.equal(h.writes.length,0);
  for(const opts of [{unit:'METER'},{unit:null},{machineStatus:'MAINTENANCE'},{stepStatus:'DRAFT'}]){const x=serviceHarness(opts);await assert.rejects(x.service.createOperationStandard(draft,'creator'));assert.equal(x.writes.length,0);}
});
test('historical observations resolve their own range even when newer range is active',()=>{
  const standards=[{id:'old',machineId:'m',routingStepId:'s',status:'RETIRED',outputUnit:'PIECE',activatedAt:'2026-11-20T00:00:00Z',minGoodPerHour:'500',maxGoodPerHour:'800'},{id:'new',machineId:'m',routingStepId:'s',status:'ACTIVE',outputUnit:'PIECE',activatedAt:'2026-12-01T00:00:00Z',minGoodPerHour:'600',maxGoodPerHour:'1200'}];
  const old=policy.asOfStandard(standards,'m','s','PIECE','2026-11-30T00:00:00Z');assert.equal(old.id,'old');assert.equal(policy.capacityBand(900,old.minGoodPerHour,old.maxGoodPerHour),'ABOVE');
});
test('migration is additive and rejects one-sided bounds even under SQL NULL semantics',()=>{
  const sql=read('prisma/migrations/20261201120000_production_capacity_range/migration.sql');assert.match(sql,/"minGoodPerHour" IS NULL AND "maxGoodPerHour" IS NULL/);assert.match(sql,/"minGoodPerHour" IS NOT NULL AND "maxGoodPerHour" IS NOT NULL/);assert.match(sql,/"minGoodPerHour" <= "goodPerHour"/);assert.match(sql,/"goodPerHour" <= "maxGoodPerHour"/);assert.doesNotMatch(sql,/UPDATE |DELETE |DROP |TRUNCATE /i);
});
test('existing protected page, form and chart use exact product/operation and preserve historical bounds',()=>{
  const ui=read('app/(erp)/production/standards/operation-standards-client.tsx'),svc=read('modules/production/operation-standard-service.ts');assert.match(ui,/goodPerHour, minGoodPerHour, maxGoodPerHour, notes/);assert.match(ui,/نمودار ظرفیت ساعتی دستگاه/);assert.match(ui,/routingVersion.productProfile.item/);assert.match(ui,/o.capacityBand/);assert.match(svc,/standard\?\.minGoodPerHour/);assert.match(svc,/standard\?\.maxGoodPerHour/);assert.match(read('app/api/production/standards/route.ts'),/authorizeGlobalRequest/);
});
