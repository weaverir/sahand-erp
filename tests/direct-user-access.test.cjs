const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(p, imports = {}) {
  const result = ts.transpileModule(fs.readFileSync(path.join(root,p),'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
  assert.deepEqual(result.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[]);
  const m={exports:{}};new Function('require','module','exports',result.outputText)(id=>{assert.ok(Object.hasOwn(imports,id),`Unexpected import: ${id}`);return imports[id];},m,m.exports);return m.exports;
}
const policy=load('modules/permissions/direct-access-policy.ts');
const grant=(scope='ALL',isAllowed=true)=>({scope,isAllowed});
const role=(key,permissions,isSystem=false)=>({role:{key,isSystem,permissions}});
const erp=(extra={})=>({id:'u',accessLevel:'ERP',roles:[],employeeAssignments:[],directPermissions:[],...extra});
const check=async (user, key='hr.test', assignmentId)=>{
  let args;const prisma={user:{findFirst:async x=>{args=x;return user;}}};
  const engine=load('modules/permissions/access-control.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/generated/prisma/client':{DataScope:{ALL:'ALL',OWN:'OWN',DEPARTMENT:'DEPARTMENT',ASSIGNED:'ASSIGNED'}}});
  const result=await engine.checkPermission({userId:'u',permission:key,assignmentId});return {result,args};
};
test('direct HR role grants without an assignment and survives changes of assignment',async()=>{
  const roles=[role('hr_manager',[grant()],true)];
  for (const employeeAssignments of [[],[{id:'new',roles:[],permissions:[]}]]) {
    const {result}=await check(erp({roles,employeeAssignments}));assert.equal(result.allowed,true);assert.deepEqual(result.scopes,['ALL']);
  }
});
test('personal allowance without a role; narrowing an inherited ALL; deny; legacy explicit deny retained',async()=>{
  assert.deepEqual((await check(erp({directPermissions:[grant('OWN')]}))).result.scopes,['OWN']);
  const roles=[role('hr_manager',[grant()])];
  assert.deepEqual((await check(erp({roles,directPermissions:[grant('OWN')]}))).result.scopes,['OWN']);
  assert.equal((await check(erp({roles,directPermissions:[grant('ALL',false)]}))).result.allowed,false);
  assert.equal((await check(erp({roles:[role('worker',[grant('ALL',false)])],directPermissions:[grant()]}))).result.allowed,false);
});
test('existing assignment grants and deny are preserved without any personal override',async()=>{
  const a={id:'a',roles:[role('worker',[grant('ASSIGNED')])],permissions:[grant('OWN')]};
  assert.deepEqual((await check(erp({employeeAssignments:[a]}))).result.scopes,['ASSIGNED','OWN']);
  a.permissions.push(grant('ALL',false));assert.equal((await check(erp({employeeAssignments:[a]}))).result.allowed,false);
});
test('invalid assignment and non-ERP cannot use direct permissions; active and expiry predicates are server-side',async()=>{
  assert.equal((await check(erp({directPermissions:[grant()]}),'hr.test','other')).result.allowed,false);
  assert.equal((await check(erp({accessLevel:'NONE',directPermissions:[grant()]}))).result.allowed,false);
  const {args}=await check(erp());const select=args.select;
  assert.equal(args.where.isActive,true);assert.equal(select.directPermissions.where.isActive,true);
  assert.ok(select.directPermissions.where.OR[1].expiresAt.gt instanceof Date);
  assert.equal(select.directPermissions.where.permission.module.isActive,true);
  assert.equal(select.roles.where.role.isActive,true);assert.equal(select.roles.select.role.select.permissions.where.permission.module.isActive,true);
});
test('technical admin cannot gain a business decision by implicit bypass; existing admin navigation exception stays',async()=>{
  const user=erp({roles:[role('system_admin',[],true)]});
  assert.equal((await check(user,'hr.recruitment.initial.review.hr')).result.allowed,false);
  assert.equal((await check(user,'correspondence.task_notification.receive')).result.allowed,false);
  assert.equal((await check(user,'organization.chart.view')).result.allowed,true);
});
test('protected role delegation and scope validation',()=>{
  for (const key of ['system_admin','super_admin']) for (const isSystem of [true,false]) assert.equal(policy.canAssignDirectRole({key,isSystem,isActive:true}),false);
  assert.equal(policy.canAssignDirectRole({key:'hr_manager',isSystem:true,isActive:true}),true);
  assert.equal(policy.canAssignDirectRole({key:'unknown_system_role',isSystem:true,isActive:true}),false);
  assert.equal(policy.canAssignDirectRole({key:'sales.expert',isSystem:false,isActive:true}),true);
  assert.equal(policy.canAssignDirectRole({key:'hr_manager',isSystem:true,isActive:false}),false);
  assert.equal(policy.canEditRole({key:'hr_manager',isSystem:true,isActive:true}),false);
  for(const scope of ['ALL','OWN','DEPARTMENT','ASSIGNED'])assert.ok(policy.isDirectScope(scope));
  for(const scope of ['UNIT','SUBTREE','NONE',null])assert.ok(!policy.isDirectScope(scope));
});
function setup({admin=true,origin=true,target=true,roleKey='hr_manager',roleSystem=true}={}) {
  class OrganizationApiError extends Error {constructor(message,status=400){super(message);this.status=status;}}
  let writes=0,transactions=0,audits=0;let roleData,permissionData,templateData;
  const tx={user:{findFirst:async()=>target?{id:'user'}:null},role:{findUnique:async()=>({id:'role',key:roleKey,isSystem:roleSystem,isActive:true,permissions:[]}),create:async({data})=>{writes++;return{id:'role',...data};},update:async({data})=>{writes++;return{id:'role',key:roleKey,...data};}},rolePermission:{deleteMany:async()=>{},createMany:async({data})=>{templateData=data;}},permission:{findFirst:async()=>({id:'perm'}),count:async({where})=>where.id.in.length},userRole:{findUnique:async()=>null,upsert:async args=>{writes++;roleData=args;return{id:'grant',...args.create};}},userPermission:{findUnique:async()=>null,upsert:async args=>{writes++;permissionData=args;return{id:'grant',...args.create};}},organizationAuditLog:{create:async()=>{audits++;}}};
  const prisma={$transaction:async f=>{transactions++;return f(tx);}};
  const route=load('app/api/organization/user-access/route.ts',{'next/server':{NextResponse:{json:(body,options)=>({body,...options})}},'@/libs/prisma':{prisma},'@/modules/auth/auth.middleware':{assertSameOriginRequest:()=>{if(!origin)throw Error('origin');}},'@/modules/organization/organization-api':{requireOrganizationAccess:async()=>({actor:{id:'admin'},isSystemAdmin:admin,isSuperAdmin:false}),OrganizationApiError,jsonError:e=>({status:e.status??500,body:{message:e.message}}),parseDate:x=>x?new Date(x):null},'@/modules/permissions/direct-access-policy':policy,'@/modules/permissions/access-control':{getUserPermissionSnapshot:async()=>({permissions:[],globalPermissions:[]})}});
  return {post:body=>route.POST({json:async()=>body}),counts:()=>({writes,transactions,audits,roleData,permissionData,templateData})};
}
test('direct role API: non-admin, cross-origin, self, protected role and invalid target are rejected without writes',async()=>{
  for(const [opts,userId,status] of [[{admin:false},'user',403],[{origin:false},'user',403],[{},'admin',403],[{roleKey:'system_admin'},'user',403],[{target:false},'user',404]]){
    const api=setup(opts);const res=await api.post({action:'GRANT_ROLE',userId,roleId:'role'});assert.equal(res.status,status);assert.equal(api.counts().writes,0);assert.equal(api.counts().audits,0);
  }
});
test('assigning HR creates a UserRole with an atomic audit; user-specific deny persists separately',async()=>{
  const api=setup();assert.equal((await api.post({action:'GRANT_ROLE',userId:'user',roleId:'role'})).status,200);
  assert.equal(api.counts().roleData.create.userId,'user');assert.equal(api.counts().roleData.create.assignedById,'admin');assert.equal(api.counts().audits,1);
  assert.equal((await api.post({action:'SET_PERMISSION',userId:'user',permissionId:'perm',scope:'OWN',isAllowed:false})).status,200);
  assert.equal(api.counts().permissionData.create.scope,'OWN');assert.equal(api.counts().permissionData.create.isAllowed,false);assert.equal(api.counts().audits,2);
  assert.equal((await api.post({action:'SET_PERMISSION',userId:'user',permissionId:'perm',scope:'UNIT',isAllowed:true})).status,400);assert.equal(api.counts().writes,2);
});
test('leave reviewer direct production role only affects a unique active primary unit',async()=>{
  const {getLeaveReviewerContext}=load('modules/attendance/leave-reviewer-context.ts',{'server-only':{},'./leave-request-policy':{}});
  const user={isActive:true,isSystem:false,accessLevel:'ERP',roles:[{role:{key:'production_manager'}}],employeeAssignments:[{id:'p',organizationUnitId:'u1',isPrimary:true,roles:[]},{id:'s',organizationUnitId:'u2',isPrimary:false,roles:[]}]};
  const client={user:{findUnique:async()=>user}};
  let ctx=await getLeaveReviewerContext(client,'u');assert.deepEqual(ctx.reviewerAssignments.map(x=>x.roleKeys),[['production_manager'],[]]);
  user.employeeAssignments[1].isPrimary=true;ctx=await getLeaveReviewerContext(client,'u');assert.deepEqual(ctx.reviewerAssignments.map(x=>x.roleKeys),[[],[]]);
  user.employeeAssignments=[];ctx=await getLeaveReviewerContext(client,'u');assert.deepEqual(ctx.reviewerAssignments,[]);
});

test('custom role creation and editing persist validated template permissions; protected role keys cannot be created or edited',async()=>{
  const api=setup();const permissions=[{permissionId:'perm',scope:'ALL',isAllowed:true}];
  assert.equal((await api.post({action:'SAVE_ROLE',name:'Sales expert',key:'sales.expert',permissions})).status,200);
  assert.deepEqual(api.counts().templateData,[{...permissions[0],roleId:'role'}]);assert.equal(api.counts().audits,1);
  assert.equal((await api.post({action:'SAVE_ROLE',name:'Admin',key:'system_admin',permissions})).status,400);
  assert.equal((await api.post({action:'SAVE_ROLE',roleId:'role',name:'HR',permissions})).status,403);
  const editable=setup({roleSystem:false,roleKey:'sales.expert'});assert.equal((await editable.post({action:'SAVE_ROLE',roleId:'role',name:'Sales',permissions})).status,200);
  assert.equal((await editable.post({action:'SAVE_ROLE',roleId:'role',name:'Sales',permissions:[...permissions,...permissions]})).status,400);
  assert.equal(editable.counts().writes,1);
});
