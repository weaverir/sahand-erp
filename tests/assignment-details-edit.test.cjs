const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const read = p => fs.readFileSync(p, 'utf8');
function load(file, imports) {
  const out = ts.transpileModule(read(file), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});
  assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  const m={exports:{}};
  new Function('require','module','exports',out.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];},m,m.exports);
  return m.exports;
}
const revision = '2026-12-01T00:00:00.000Z';
const original = {id:'assignment',userId:'employee',organizationUnitId:'unit',positionId:'pos',responsibilityTitle:null,managerAssignmentId:'manager',locationId:null,status:'ACTIVE',assignmentType:'PRIMARY',isPrimary:true,startDate:new Date('2020-01-01'),endDate:null,notes:'previous',updatedAt:new Date(revision)};
function fixture(opts={}) {
  let state={row:{...original,...opts.row},history:[],audit:[],shiftChecks:[]};let transactions=0;
  class ManagerChainError extends Error {constructor(msg,statusCode){super(msg);this.statusCode=statusCode;}}
  class OrganizationShiftConflictError extends Error {}
  const route=load('app/api/organization/assignments/[id]/route.ts',{
    '@/modules/organization/manager-chain':{ManagerChainError,assertManagerChain:async()=>assert.fail('manager must remain unchanged')},
    '@/modules/shifts/organization-shift-guard':{OrganizationShiftConflictError,assertEmployeeShiftCompatibility:async(tx,id)=>{tx.recordShift(id);if(opts.shiftFail)throw new OrganizationShiftConflictError('conflict');}},
    '@/modules/shifts/shift-write-transaction':{runShiftWrite:async fn=>{transactions++;const draft=structuredClone(state);const tx={
      employeeAssignment:{findUnique:async({where})=>where.id==='assignment'?structuredClone(draft.row):where.id==='manager'?{status:'ACTIVE',endDate:null}:null,findFirst:async()=>null,update:async({where,data})=>{
        assert.equal(where.id,'assignment');assert.ok(Object.keys(data).every(k=>['location','notes'].includes(k)));
        if(data.location)draft.row.locationId=data.location.connect?.id??null;
        if(Object.hasOwn(data,'notes'))draft.row.notes=data.notes;
        draft.row.updatedAt=new Date('2026-12-01T00:01:00Z');return structuredClone(draft.row);
      }},organizationUnit:{findUnique:async()=>({status:'ACTIVE'})},organizationPosition:{findUnique:async()=>({isActive:true})},organizationLocation:{findUnique:async({where})=>where.id==='factory'?{status:'ACTIVE'}:where.id==='closed'?{status:'INACTIVE'}:null},
      organizationAssignmentHistory:{create:async({data})=>draft.history.push(data)},organizationAuditLog:{create:async({data})=>{if(opts.auditFail)throw Error('audit');draft.audit.push(data);}},recordShift:id=>draft.shiftChecks.push(id)};
      const result=await fn(tx);state=draft;return result;
    }},'@/libs/prisma':{},'next/server':{},'@/libs/api-response':{successResponse:data=>({status:200,data}),errorResponse:(error,status)=>({status,error})},
    '@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{if(opts.originFail)throw Object.assign(Error('origin'),{statusCode:403});},authorizeRequest:async(_req,key)=>{assert.equal(key,'organization.assignments.manage');return {user:{id:'hr'},permission:{scopes:opts.scopes??['ALL']}};}}
  });
  return {patch:body=>route.PATCH({headers:{get:()=>null},json:async()=>body},{params:Promise.resolve({id:'assignment'})}),state:()=>structuredClone(state),transactions:()=>transactions};
}
const request = patch=>({expectedUpdatedAt:revision,...patch});
test('adds a location and notes on original assignment without changing membership, dates, roles or manager; audits both',async()=>{
  const f=fixture();assert.equal((await f.patch(request({locationId:'factory',notes:'new'}))).status,200);
  const s=f.state();assert.deepEqual(s.row,{...original,locationId:'factory',notes:'new',updatedAt:new Date('2026-12-01T00:01:00Z')});
  assert.equal(s.history[0].assignmentId,'assignment');assert.equal(s.history[0].previousData.locationId,null);assert.equal(s.history[0].newData.locationId,'factory');assert.equal(s.history[0].newData.notes,'new');assert.equal(s.audit[0].actorUserId,'hr');assert.deepEqual(s.shiftChecks,['employee']);
});
test('clears only direct location to inherit organizational unit without modifying notes',async()=>{
  const f=fixture({row:{locationId:'factory'}});assert.equal((await f.patch(request({locationId:null}))).status,200);assert.equal(f.state().row.locationId,null);assert.equal(f.state().row.notes,'previous');
});
test('stale revision, ended or suspended assignment, invalid or inactive location reject without writes',async()=>{
  for(const [opts,body,status] of [[{},request({expectedUpdatedAt:'2020-01-01T00:00:00.000Z',locationId:'factory'}),409],[{row:{status:'ENDED'}},request({locationId:'factory'}),409],[{row:{status:'SUSPENDED'}},request({locationId:'factory'}),409],[{row:{endDate:new Date('2020-01-02')}},request({locationId:'factory'}),409],[{},request({locationId:'closed'}),400],[{},request({locationId:'missing'}),400],[{},request({locationId:''}),400],[{},request({locationId:17}),400]]){
    const f=fixture(opts);const before=f.state();assert.equal((await f.patch(body)).status,status);assert.deepEqual(f.state(),before);
  }
});
test('only global permission, valid origin and details allowlist accepted, including legacy location patch',async()=>{
  for(const [opts,body,status] of [[{scopes:['OWN']},request({locationId:'factory'}),403],[{scopes:['DEPARTMENT']},{locationId:'factory'},403],[{scopes:['OWN']},request({notes:'x'}),403],[{originFail:true},request({locationId:'factory'}),403],[{},request({locationId:'factory',organizationUnitId:'other'}),400],[{},request({locationId:'factory',managerAssignmentId:null}),400],[{},request({locationId:'factory',userId:'other'}),400],[{},request({}),400],[{},request({expectedUpdatedAt:null,locationId:'factory'}),400]]){
    const f=fixture(opts);const before=f.state();assert.equal((await f.patch(body)).status,status);assert.equal(f.transactions(),0);assert.deepEqual(f.state(),before);
  }
});
test('no-op does not add audit; audit and shift errors roll back the update',async()=>{
  const f=fixture();const before=f.state();assert.equal((await f.patch(request({locationId:null,notes:'previous'}))).status,200);assert.deepEqual(f.state(),before);
  for(const [opts,status] of [[{auditFail:true},500],[{shiftFail:true},409]]){const f=fixture(opts);const before=f.state();assert.equal((await f.patch(request({locationId:'factory'}))).status,status);assert.deepEqual(f.state(),before);}
});
test('UI selects current location, shows inheritance, PATCHes same ID with revision, keeps old workflows and refreshes organization data',()=>{
  const ui=read('components/organization/assignments-manager.tsx');assert.match(ui,/ویرایش انتصاب/);assert.match(ui,/استفاده از محل واحد سازمانی/);assert.match(ui,/expectedUpdatedAt: row.updatedAt/);assert.match(ui,/locationChanged \? \{ locationId: locationId \|\| null \}/);assert.match(ui,/canEditDetails &&/);assert.match(ui,/setEditingManager\(row\)/);assert.match(ui,/endAssignment\(row\)/);assert.match(ui,/onUpdated\(\)/);assert.match(read('app/(erp)/organization/page.tsx'),/onUpdated=\{refresh\}/);assert.match(read('app/api/organization/assignments/route.ts'),/await authorizeGlobalRequest\(request, "organization\.assignments\.manage"\)/);
  for(const file of ['components/organization/assignments-manager.tsx','app/(erp)/organization/page.tsx','app/api/organization/assignments/route.ts']){const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true});assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);}
});
