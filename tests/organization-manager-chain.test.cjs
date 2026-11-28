const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function load(file, imports = {}) {
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const m = {exports:{}};
  new Function('require','module','exports',out.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];},m,m.exports);
  return m.exports;
}
const guard = load('modules/organization/manager-chain.ts');
const policy = load('modules/correspondence/policy.ts');
const at = new Date('2026-11-28T00:00:00Z');
const row = (id, userId, managerAssignmentId, patch={}) => ({id,userId,managerAssignmentId,status:'ACTIVE',startDate:new Date('2020-01-01T00:00:00Z'),endDate:null,user:{isActive:true,accessLevel:'ERP'},organizationUnitId:'prod',positionId:null,responsibilityTitle:'مسئولیت',locationId:null,isPrimary:true,assignmentType:'PRIMARY',notes:'preserve',...patch});
const graph = [row('operator','operator-user',null),row('shift','shift-user','production'),row('production','production-user','ceo'),row('ceo','ceo-user',null)];
const client = rows => ({employeeAssignment:{findUnique:async({where})=>structuredClone(rows.find(a=>a.id===where.id)||null)}});
const assertChain = (rows, managerId) => guard.assertManagerChain(client(rows),rows[0],managerId,at);
test('existing operator can attach to shift and chain reaches production and CEO; root may remain null',async()=>{await assertChain(graph,'shift');await assertChain(graph,null);const projected=graph.map(a=>({...a,active:true,managerAssignmentId:a.id==='operator'?'shift':a.managerAssignmentId}));assert.deepEqual(policy.getReportingChain('operator',projected).map(a=>a.id),['shift','production','ceo']);});
test('same assignment, indirect cycle and same person under alternate assignment cannot become manager',async()=>{await assert.rejects(assertChain(graph,'operator'),guard.ManagerChainError);await assert.rejects(assertChain(graph.map(a=>a.id==='ceo'?{...a,managerAssignmentId:'operator'}:a),'shift'),guard.ManagerChainError);await assert.rejects(assertChain([...graph,row('other-role','operator-user',null)],'other-role'),guard.ManagerChainError);await assert.rejects(assertChain(graph.map(a=>a.id==='ceo'?{...a,userId:'shift-user'}:a),'shift'),guard.ManagerChainError);});
test('existing self-person chain cannot send or forward via another assignment of the same user',()=>{assert.throws(()=>policy.getReportingChain('operator',[{...graph[0],active:true,managerAssignmentId:'shift'},{...graph[1],active:true,userId:'operator-user',managerAssignmentId:null}]),{code:'CYCLE'});});
for(const [name,patch] of [['future',{startDate:new Date(+at+1)}],['expired',{endDate:at}],['inactive',{status:'SUSPENDED'}],['disabled account',{user:{isActive:false,accessLevel:'ERP'}}],['candidate',{user:{isActive:true,accessLevel:'CANDIDATE'}}],['missing ancestor',{managerAssignmentId:'absent'}]]) test('manager chain fails closed: '+name,async()=>{await assert.rejects(assertChain(graph.map(a=>a.id==='production'?{...a,...patch}:a),'shift'),guard.ManagerChainError);});
function fixture(opts={}) {
  let state={rows:structuredClone(graph),history:[],audit:[],shiftChecks:[]};let transactions=0;
  if(opts.cycle)state.rows.find(a=>a.id==='ceo').managerAssignmentId='operator';
  class ShiftError extends Error {}
  const route=load('app/api/organization/assignments/[id]/route.ts',{
    '@/modules/organization/manager-chain':guard,
    '@/modules/shifts/organization-shift-guard':{OrganizationShiftConflictError:ShiftError,assertEmployeeShiftCompatibility:async(tx,userId)=>{tx.recordShift(userId);if(opts.shiftFail)throw new ShiftError('shift conflict');}},
    '@/modules/shifts/shift-write-transaction':{runShiftWrite:async fn=>{transactions++;const draft=structuredClone(state);const tx={...client(draft.rows),organizationUnit:{findUnique:async()=>({status:'ACTIVE'})},organizationPosition:{findUnique:async()=>null},organizationLocation:{findUnique:async()=>null},organizationAssignmentHistory:{create:async({data})=>{draft.history.push(data);}},organizationAuditLog:{create:async({data})=>{if(opts.auditFail)throw Error('audit failed');draft.audit.push(data);}},recordShift:id=>draft.shiftChecks.push(id)};tx.employeeAssignment.findFirst=async()=>null;tx.employeeAssignment.update=async({where,data})=>{const old=draft.rows.find(a=>a.id===where.id);assert.deepEqual(Object.keys(data),['managerAssignment']);old.managerAssignmentId=data.managerAssignment.connect?.id??null;return structuredClone(old);};const result=await fn(tx);state=draft;return result;}},
    '@/libs/prisma':{},'next/server':{},
    '@/libs/api-response':{successResponse:data=>({status:200,data}),errorResponse:(error,status)=>({status,error})},
    '@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{if(opts.originFail)throw Object.assign(Error('origin'),{statusCode:403});},authorizeRequest:async(_req,key)=>{assert.equal(key,'organization.assignments.manage');return {user:{id:'admin'},permission:{scopes:opts.scope||['ALL']}};}}
  });
  return {patch:(body,id='operator')=>route.PATCH({headers:{get:()=>null},json:async()=>body},{params:Promise.resolve({id})}),state:()=>structuredClone(state),transactions:()=>transactions};
}
test('actual PATCH changes only manager relation on original assignment and writes existing history/audit',async()=>{const h=fixture();const before=h.state().rows[0];const response=await h.patch({managerAssignmentId:'shift',expectedManagerAssignmentId:null});assert.equal(response.status,200);const after=h.state();assert.deepEqual(after.rows[0],{...before,managerAssignmentId:'shift'});assert.equal(after.rows.length,graph.length);assert.equal(after.history[0].assignmentId,'operator');assert.equal(after.history[0].previousData.managerAssignmentId,null);assert.equal(after.history[0].newData.managerAssignmentId,'shift');assert.equal(after.audit[0].actorUserId,'admin');assert.deepEqual(after.shiftChecks,['operator-user']);assert.equal((await h.patch({managerAssignmentId:null,expectedManagerAssignmentId:'shift'})).status,200);assert.deepEqual(h.state().rows[0],before);});
test('actual PATCH stale expected manager is rejected without writes',async()=>{const h=fixture();assert.equal((await h.patch({managerAssignmentId:'shift',expectedManagerAssignmentId:null})).status,200);const before=h.state();assert.equal((await h.patch({managerAssignmentId:'production',expectedManagerAssignmentId:null})).status,409);assert.deepEqual(h.state(),before);});
for(const [name,options,status] of [['cycle',{cycle:true},400],['global scope',{scope:['OWN']},403],['origin',{originFail:true},403],['audit rollback',{auditFail:true},500],['shift guard rollback',{shiftFail:true},409]])test('actual PATCH protects '+name,async()=>{const h=fixture(options);const before=h.state();assert.equal((await h.patch({managerAssignmentId:'shift',expectedManagerAssignmentId:null})).status,status);assert.deepEqual(h.state(),before);if(options.scope||options.originFail)assert.equal(h.transactions(),0);});
test('UI edits same id with expected manager, shows chain, and new grants never default to admin',()=>{const ui=read('components/organization/assignments-manager.tsx');assert.match(ui,/تعیین مدیر مستقیم/);assert.match(ui,/پیش‌نمایش مسیر گزارش‌دهی/);assert.match(ui,/req\("PATCH", \{ managerAssignmentId: managerId \|\| null, expectedManagerAssignmentId:/);assert.match(read('app/api/organization/assignments/route.ts'),/await assertManagerChain\(tx/);assert.match(read('app/api/organization/assignments/[id]/transfer/route.ts'),/await assertManagerChain\(tx/);const sql=read('prisma/migrations/20261128130000_correspondence_referral_scope/migration.sql');assert.match(sql,/INSERT INTO "Permission"/);assert.doesNotMatch(sql,/INSERT INTO "RolePermission"|UPDATE "EmployeeAssignment"|DELETE FROM/);assert.match(read('prisma/seed.ts'),/permission.key.startsWith\("correspondence.referral\."\) \|\|/);assert.match(read('modules/permissions/access-control.ts'),/!permission.startsWith\("correspondence.referral\."\)/);});
