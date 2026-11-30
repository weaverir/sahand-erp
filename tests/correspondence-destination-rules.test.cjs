const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
function load(f,imports={}){
 const out=ts.transpileModule(read(f),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},reportDiagnostics:true});
 assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
 const m={exports:{}};new Function('require','module','exports',out.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),id);return imports[id];},m,m.exports);return m.exports;
}
const policy=load('modules/correspondence/policy.ts');
const rules=load('modules/correspondence/referral-scope.ts',{'./policy':policy});
const command={action:'cross_unit',mode:'SELECTED',unitIds:['gamma'],targetAssignmentIds:['target'],expectedVersion:0};
const rule={...command,version:1};
const node=(id,organizationUnitId,managerAssignmentId=null)=>({id,organizationUnitId,managerAssignmentId});
test('exact assignment or exact unit is sufficient only inside an independently granted direction',()=>{
 assert.ok(rules.destinationAllowed(rule,'actor',node('target','alpha')));
 assert.ok(rules.destinationAllowed(rule,'actor',node('other','gamma')));
 assert.ok(!rules.destinationAllowed(rule,'actor',node('other','gamma-child')));
 assert.ok(!rules.destinationAllowed(rule,'actor',node('alternate-assignment','alpha')));
});
test('direct reports, none, all and missing rule are independent; invalid rules fail closed',()=>{
 const r={...rule,action:'down',mode:'DIRECT_REPORTS',unitIds:[],targetAssignmentIds:[]};
 assert.ok(rules.destinationAllowed(r,'actor',node('child','any','actor')));
 assert.ok(!rules.destinationAllowed(r,'actor',node('grandchild','any','child')));
 assert.ok(!rules.destinationAllowed({...r,action:'cross_unit'},'actor',node('child','any','actor')));
 assert.ok(!rules.destinationAllowed({...r,mode:'NONE'},'actor',node('child','any','actor')));
 assert.ok(!rules.destinationAllowed({...r,mode:'UNKNOWN'},'actor',node('child','any','actor')));
 assert.ok(rules.destinationAllowed({...r,mode:'ALL'},'actor',node('other','elsewhere')));
 assert.ok(!rules.destinationAllowed({...r,mode:'ALL',unitIds:['x']},'actor',node('other','x')));
 assert.ok(rules.destinationAllowed(undefined,'actor',node('other','elsewhere')));
});
test('strict parser rejects empty or duplicate lists, invalid modes, excess ids, injected fields and invalid versions',()=>{
 assert.deepEqual(rules.parseDestinationRule(command),command);
 for(const patch of [{action:'approve'},{mode:'ANY'},{mode:'DIRECT_REPORTS',unitIds:[],targetAssignmentIds:[]},{mode:'NONE'},{unitIds:[],targetAssignmentIds:[]},{unitIds:['a','a']},{unitIds:[' ']},{unitIds:[' a']},{unitIds:Array.from({length:101},(_,i)=>String(i))},{expectedVersion:-1},{expectedVersion:1.5},{expectedVersion:2147483647},{actorId:'forged'},{permissionId:'foreign'}])assert.throws(()=>rules.parseDestinationRule({...command,...patch}));
});
class OrganizationApiError extends Error{constructor(message,status=400){super(message);this.status=status;}}
function fixture(flags={}){
 let state={rule:null,audits:[]};
 const prisma={$transaction:async(fn,options)=>{
  assert.equal(options.isolationLevel,'Serializable');const draft=structuredClone(state);
  const tx={
   employeeAssignment:{findFirst:async()=>flags.inactive?null:{userId:'owner'},findUnique:async()=>({userId:'owner'}),count:async({where})=>where.id.in.filter(id=>id==='target').length,findMany:async()=>[{id:'target'}]},
   organizationUnit:{count:async({where})=>where.id.in.filter(id=>id==='gamma').length,findMany:async()=>[{id:'gamma',name:'unit'}]},
   permission:{findFirst:async()=>flags.unregistered?null:{id:'permission'}},
   correspondenceDestinationRule:{findUnique:async()=>draft.rule,findMany:async()=>draft.rule?[draft.rule]:[],create:async({data})=>{draft.rule={...data,version:1};},updateMany:async({data,where})=>{if(flags.cas||draft.rule.version!==where.version)return {count:0};draft.rule={...draft.rule,...data};return {count:1};}},
   organizationAuditLog:{create:async({data})=>{if(flags.auditFail)throw Error('audit unavailable');draft.audits.push(data);}},
  };const value=await fn(tx);state=draft;return value;
 }};
 const response=(body,options={})=>({body,status:options.status??200,headers:options.headers});
 const api=load('app/api/organization/assignments/[id]/correspondence-destinations/route.ts',{
  'next/server':{NextResponse:{json:response}},'@/libs/prisma':{prisma},'@/generated/prisma/client':{Prisma:{TransactionIsolationLevel:{Serializable:'Serializable'},JsonNull:null}},
  '@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{if(flags.origin){const err=new Error('origin');err.statusCode=403;throw err;}}},
  '@/modules/organization/organization-api':{requireOrganizationAccess:async()=>{if(flags.forbidden)throw new OrganizationApiError('no access',403);return {actor:{id:'admin'},isSystemAdmin:!!flags.admin,isSuperAdmin:false};},OrganizationApiError,jsonError:e=>response({error:e.message},{status:e.status??500})},
  '@/modules/permissions/access-control':{checkPermission:async()=>({allowed:!flags.denied,scopes:flags.scope??['ALL']})},'@/modules/correspondence/referral-scope':rules
 });
 const context={params:Promise.resolve({id:'owner-assignment'})};
 return {flags,state:()=>structuredClone(state),put:body=>api.PUT({json:async()=>body},context),get:()=>api.GET({},context)};
}
test('actual admin API saves one rule, audit and exact version; GET is private no-store',async()=>{
 const h=fixture();const first=await h.put(command);assert.equal(first.status,200);assert.equal(first.body.data.version,1);
 assert.equal(h.state().audits.length,1);assert.equal(h.state().audits[0].actorUserId,'admin');assert.equal(h.state().audits[0].entityId,'owner-assignment');assert.equal(h.state().audits[0].action,'CORRESPONDENCE_DESTINATIONS_CHANGED');
 const g=await h.get();assert.equal(g.headers['Cache-Control'],'private, no-store');assert.equal(g.body.data.rules.length,1);
 const before=h.state();assert.equal((await h.put(command)).status,409);assert.deepEqual(h.state(),before);
 const result=await h.put({...command,mode:'NONE',unitIds:[],targetAssignmentIds:[],expectedVersion:1});assert.equal(result.body.data.version,2);assert.equal(h.state().rule.mode,'NONE');assert.equal(h.state().audits.length,2);
});
test('API blocks cross-origin, missing authority, narrow grant, inactive owner and missing permission before writes',async()=>{
 for(const [flags,status] of [[{origin:true},403],[{forbidden:true},403],[{scope:['UNIT']},403],[{denied:true},403],[{inactive:true},404],[{unregistered:true},409]]){
  const h=fixture(flags);assert.equal((await h.put(command)).status,status);assert.deepEqual(h.state(),{rule:null,audits:[]});
 }
 const h=fixture({scope:['UNIT']});assert.equal((await h.get()).status,403);
});
test('API rejects foreign ids and rolls back on CAS or audit failure',async()=>{
 for(const body of [{...command,unitIds:['foreign']},{...command,targetAssignmentIds:['foreign']}]){const h=fixture();assert.equal((await h.put(body)).status,409);assert.equal(h.state().rule,null);}
 const h=fixture();await h.put(command);const before=h.state();h.flags.cas=true;assert.equal((await h.put({...command,expectedVersion:1})).status,409);assert.deepEqual(h.state(),before);h.flags.cas=false;h.flags.auditFail=true;assert.equal((await h.put({...command,expectedVersion:1})).status,500);assert.deepEqual(h.state(),before);
 const fresh=fixture({auditFail:true});assert.equal((await fresh.put(command)).status,500);assert.equal(fresh.state().rule,null);
});
test('migration is additive, registration does not grant roles and compose target remains server validated',()=>{
 const sql=read('prisma/migrations/20261128150000_correspondence_destination_rules/migration.sql');assert.match(sql,/CREATE TABLE "CorrespondenceDestinationRule"/);assert.match(sql,/correspondence.referral.direct_send/);assert.doesNotMatch(sql,/INSERT INTO "(?:RolePermission|EmployeeAssignmentPermission)"|\b(?:DROP|TRUNCATE|DELETE FROM|UPDATE ")/i);
 assert.match(read('modules/permissions/access-control.ts'),/!permission.startsWith\("correspondence.referral."\)/);
 assert.match(read('app/api/correspondence/route.ts'),/targetAssignmentId/);assert.match(read('app/api/correspondence/direct-targets/[assignmentId]/route.ts'),/authenticateRequest/);
 assert.match(read('components/organization/assignment-access-manager.tsx'),/<CorrespondenceDestinationSettings/);assert.match(read('components/organization/correspondence-destination-settings.tsx'),/expectedVersion: version/);
 assert.match(read('app/(erp)/correspondence/page.tsx'),/selectedDirectRecipient/);
});
