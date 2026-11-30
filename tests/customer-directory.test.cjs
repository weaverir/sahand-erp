const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, imports = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true });
  assert.deepEqual(out.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error), []);
  const m = {exports:{}};
  new Function('require','module','exports',out.outputText)(key => {
    if (!(key in imports)) throw new Error('Unexpected import: '+key);
    return imports[key];
  },m,m.exports);
  return m.exports;
}
const policy = load('modules/sales/customer-directory-policy.ts');
test('customer query defaults, validation and safe encoded pagination', () => {
  assert.deepEqual(policy.parseCustomerDirectoryQuery({}), { q:'', status:'ALL',page:1 });
  const q = policy.parseCustomerDirectoryQuery({q:'  A&B  ',status:'INACTIVE',page:'2'});
  assert.deepEqual(q,{q:'A&B',status:'INACTIVE',page:2});
  assert.equal(policy.customerDirectoryHref(q,3),'/sales/customers?q=A%26B&status=INACTIVE&page=3');
  for(const input of [{q:['x','y']},{q:'x'.repeat(101)},{q:'x\n'},{status:'UNKNOWN'},{page:'0'},{page:'1.2'},{page:'9007199254740992'},{unexpected:'x'}]) assert.throws(()=>policy.parseCustomerDirectoryQuery(input),policy.CustomerDirectoryError);
});
function harness(grant, matching=30) {
  const calls=[];
  const tx={customer:{count:async args=>{calls.push(['count',args]);return calls.filter(c=>c[0]==='count').length===3?matching:40;},findMany:async args=>{calls.push(['findMany',args]);return [{id:'c1',code:'C1',name:'Customer',phone:null,mobile:null,isActive:true}];}}};
  const service=load('modules/sales/customer-directory-service.ts',{'server-only':{},'@/libs/prisma':{prisma:{$transaction:async(fn,opts)=>{calls.push(['transaction',opts]);return fn(tx);}}},'@/modules/permissions/access-control':{checkPermission:async(args,client)=>{assert.equal(client,tx);calls.push(['permission',args]);return grant;}},'./customer-directory-policy':policy});
  return {calls,service};
}
for(const grant of [{allowed:false,scopes:['ALL']},{allowed:true,scopes:['OWN']},{allowed:true,scopes:[]}]) test('denied or non-global users cannot read customer data '+JSON.stringify(grant), async()=>{
  const h=harness(grant);
  await assert.rejects(h.service.readCustomerDirectory('user',policy.parseCustomerDirectoryQuery({})),e=>e.statusCode===403);
  assert.deepEqual(h.calls.map(c=>c[0]),['transaction','permission']);
});
test('global permission gates all counts and records; counts unfiltered, result filtered and page clamped',async()=>{
  const h=harness({allowed:true,scopes:['ALL']});
  const result=await h.service.readCustomerDirectory('user',policy.parseCustomerDirectoryQuery({q:'ABC',status:'INACTIVE',page:'999'}));
  assert.deepEqual(h.calls[1],['permission',{userId:'user',permission:'sales.customer.view'}]);
  assert.deepEqual(h.calls[2],['count',{where:{isActive:true}}]);
  assert.deepEqual(h.calls[3],['count',{where:{isActive:false}}]);
  const query=h.calls[5][1];
  assert.deepEqual(query.where,h.calls[4][1].where);
  assert.equal(query.where.isActive,false);assert.equal(query.where.OR.length,4);
  assert.equal(query.skip,25);assert.equal(query.take,25);
  assert.deepEqual(query.orderBy,[{name:'asc'},{id:'asc'}]);
  assert.deepEqual(Object.keys(query.select).sort(),['code','id','isActive','mobile','name','phone']);
  assert.equal(result.page,2);assert.equal(result.pageCount,2);assert.equal(result.matching,30);assert.equal(result.active+result.inactive,80);
});
test('empty result uses real zero count and page one', async()=>{
  const h=harness({allowed:true,scopes:['ALL']},0);
  const r=await h.service.readCustomerDirectory('user',policy.parseCustomerDirectoryQuery({page:'42'}));
  assert.equal(r.matching,0);assert.equal(r.page,1);assert.equal(r.pageCount,1);assert.equal(h.calls[5][1].skip,0);
});
test('sidebar and server page use existing global customer permission, independent of order permission',()=>{
  const shell=fs.readFileSync(path.join(root,'components/layout/erp-shell.tsx'),'utf8');
  assert.match(shell,/href: "\/sales\/customers".*requiredGlobalPermissions: \["sales\.customer\.view"\]/);
  const page=fs.readFileSync(path.join(root,'app/(erp)/sales/customers/page.tsx'),'utf8');
  assert.match(page,/requirePagePermission\(CUSTOMER_VIEW\)/);assert.match(page,/redirect\("\/forbidden"\)/);
  assert.doesNotMatch(page,/sales\.sales_order\.view|use cache/);
});
