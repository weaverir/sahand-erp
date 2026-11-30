const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
function load(file, imports = {}) {
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const m = { exports: {} };
  new Function('require','module','exports',out.outputText)(key => { assert.ok(Object.hasOwn(imports,key),key); return imports[key]; },m,m.exports);
  return m.exports;
}
const policy = load('modules/correspondence/policy.ts');
const parallel = load('modules/correspondence/parallel-policy.ts', {'./policy':policy});
const scope = load('modules/correspondence/referral-scope.ts', {'./policy':policy});
const delegateGrant = parallel.nestedReferralPermission;
const crossGrant = 'correspondence.referral.cross_unit';
const target = (assignmentId, referralKind='ACTION') => ({assignmentId,note:'Work',dueAt:null,referralKind});
const create = (targets=[target('c')],version=0) => ({kind:'CREATE',assignmentId:'b',expectedVersion:version,targets});
const delegate = (parentReferralId, expectedVersion, targets=[target('d')]) => ({kind:'DELEGATE',parentReferralId,expectedVersion,targets});
const reply = (referralId,expectedVersion,kind='REPLY') => ({kind,referralId,expectedVersion,note:'Result'});
function fixture(opts={}) {
  const graph = ['a','b','c','d','e','f','g','h','i','j','k','l','alt'].map(id=>({id,userId:id==='alt'?'A':id.toUpperCase(),managerAssignmentId:null,organizationUnitId:id,organizationUnit:{name:id},user:{fullName:id}}));
  const flags = { ...opts };
  let state={letter:{id:'letter',senderUserId:'A',senderAssignmentId:'a',currentReviewerAssignmentId:'b',status:'PENDING',version:0,returnMode:'DIRECT',routeStack:['a','b'],returnStarted:false,responseDeliveredAt:null},referrals:[],actions:[]};
  const match=(row,where)=>Object.entries(where).every(([k,v])=>k==='id'&&v&&typeof v==='object'?v.in.includes(row.id):row[k]===v);
  const matchActive=(row,where)=>(!where.status||row.id!==flags.inactive)&&(!where.userId||where.userId===row.userId)&&(!where.id||(typeof where.id==='string'?where.id===row.id:where.id.in.includes(row.id)));
  const prisma={$transaction:async(fn,settings)=>{
    assert.equal(settings.isolationLevel,'Serializable');
    const draft=structuredClone(state);
    const tx={
      permission:{findFirst:async({where})=>flags.unregistered&&where.key===delegateGrant?null:{id:where.key}},
      correspondenceDestinationRule:{findMany:async({where})=>(flags.rules??[]).filter(r=>r.assignmentId===where.assignmentId)},
      correspondenceLetter:{findUnique:async({where})=>where.id===draft.letter.id?structuredClone(draft.letter):null,updateMany:async({where,data})=>{if(flags.casFail||!match(draft.letter,where))return {count:0};const {version,...rest}=data;Object.assign(draft.letter,rest);draft.letter.version+=version.increment;return {count:1};}},
      employeeAssignment:{findFirst:async({where})=>graph.find(a=>matchActive(a,where))??null,findMany:async({where})=>graph.filter(a=>matchActive(a,where))},
      correspondenceReferral:{count:async({where})=>draft.referrals.filter(r=>match(r,where)).length,findFirst:async({where})=>draft.referrals.find(r=>match(r,where))??null,create:async({data})=>{draft.referrals.push({id:`r${draft.referrals.length+1}`,parentReferralId:null,...data});},updateMany:async({where,data})=>{const r=draft.referrals.find(r=>match(r,where));if(!r)return {count:0};Object.assign(r,data);return {count:1};}},
      correspondenceHistory:{create:async({data})=>{if(flags.failAt===draft.actions.length+1)throw Error('audit failed');draft.actions.push(data);}}
    };
    const result=await fn(tx);state=draft;return result;
  }};
  const service=load('modules/correspondence/service.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/generated/prisma/client':{Prisma:{TransactionIsolationLevel:{Serializable:'Serializable'}},EmployeeAssignmentStatus:{ACTIVE:'ACTIVE'}},'./policy':policy,'./parallel-policy':parallel,'./referral-scope':scope,'@/modules/permissions/access-control':{checkPermission:async ({userId,assignmentId,permission})=>{
    assert.equal(graph.find(row=>row.id===assignmentId)?.userId,userId);
    return {allowed:(flags.grants?.[assignmentId]??[crossGrant,delegateGrant,'correspondence.return.direct','correspondence.close']).includes(permission),scopes:flags.scopes??['ALL'],activeAssignmentId:flags.wrongAssignment&&assignmentId==='c'?'wrong':assignmentId,isSystemAdmin:!!flags.admin&&assignmentId==='c'};
  }}});
  return {flags,graph,service,act:(user,cmd,letter='letter')=>service.actOnParallelReferrals(user,letter,cmd),targets:(user,parent)=>service.listNestedReferralTargets(user,'letter',parent),state:()=>structuredClone(state),patch:fn=>fn(state)};
}
test('arbitrary three-level branches and independent siblings return only to recorded delegators',async()=>{
  const h=fixture();await h.act('B',create([target('c'),target('f')]));await h.act('C',delegate('r1',1,[target('d'),target('e','INFORMATION')]));await h.act('D',delegate('r3',2,[target('g')]));
  assert.equal(h.state().letter.currentReviewerAssignmentId,'b');assert.deepEqual(h.state().referrals.map(r=>r.parentReferralId),[null,null,'r1','r1','r3']);
  for(const [who,id] of [['C','r1'],['D','r3']])await assert.rejects(h.act(who,reply(id,3)),{code:'OPEN_REFERRALS'});
  await h.act('F',reply('r2',3));await h.act('C',reply('r1',4,'INTERIM_REPLY'));
  await h.act('G',reply('r5',5));await h.act('D',reply('r3',6));await h.act('C',reply('r1',7));
  const s=h.state();assert.equal(s.referrals[3].status,'INFORMATIONAL');assert.equal(s.letter.status,'PENDING');assert.deepEqual(s.actions.filter(a=>a.action==='REFERRAL_REPLIED').map(a=>[a.actorAssignmentId,a.toAssignmentId]),[['f','b'],['g','d'],['d','c'],['c','b']]);
  await h.service.decideLetter('B','letter',{assignmentId:'b',decision:'RETURN_RESPONSE',note:'Final',expectedVersion:8});assert.ok(h.state().letter.responseDeliveredAt);
});
test('directory and mutation share exact current actor permission and selected destination rules',async()=>{
  const h=fixture({rules:[{assignmentId:'c',action:'cross_unit',mode:'SELECTED',unitIds:[],targetAssignmentIds:['d'],version:1}]});await h.act('B',create());assert.deepEqual((await h.targets('C','r1')).map(r=>r.id),['d']);const before=h.state();await assert.rejects(h.act('C',delegate('r1',1,[target('e')])),{statusCode:403});assert.deepEqual(h.state(),before);await h.act('C',delegate('r1',1));
});
for(const [label,opts] of [['missing delegation',{grants:{c:[crossGrant]}}],['unregistered',{unregistered:true}],['narrow scope',{scopes:['OWN']}],['wrong assignment',{wrongAssignment:true}],['implicit admin',{admin:true}],['no direction',{grants:{c:[delegateGrant]}}]])test('delegation denied: '+label,async()=>{
  const h=fixture();await h.act('B',create());Object.assign(h.flags,opts);const before=h.state();await assert.rejects(h.act('C',delegate('r1',1)),{statusCode:403});assert.deepEqual(h.state(),before);
});
test('foreign actor, foreign letter, inactive assignment, main route and ancestor identities cannot be reused',async()=>{
  const h=fixture();await h.act('B',create());const before=h.state();await assert.rejects(h.act('D',delegate('r1',1)),{statusCode:403});await assert.rejects(h.act('C',delegate('r1',1),'foreign'),{statusCode:403});h.flags.inactive='c';await assert.rejects(h.act('C',delegate('r1',1)),{statusCode:403});delete h.flags.inactive;for(const id of ['a','alt','b','c'])await assert.rejects(h.act('C',delegate('r1',1,[target(id)])),{statusCode:403});assert.deepEqual(h.state(),before);await h.act('C',delegate('r1',1));await assert.rejects(h.act('D',delegate('r2',2,[target('c')])),{statusCode:403});
});
test('independent batches, stale version, and informational leaves never create or close required work incorrectly',async()=>{
  const h=fixture();await h.act('B',create([target('c'),target('f','INFORMATION')]));await assert.rejects(h.act('F',delegate('r2',1)),{statusCode:409});await assert.rejects(h.act('C',delegate('r1',0)),{code:'STALE_VERSION'});await h.act('C',delegate('r1',1));await assert.rejects(h.act('C',delegate('r1',2,[target('e')])),{code:'OPEN_REFERRALS'});await h.act('D',reply('r3',2));await h.act('C',delegate('r1',3,[target('e','INFORMATION')]));await h.act('C',reply('r1',4));await assert.rejects(h.act('C',delegate('r1',5)),{statusCode:409});
});
test('revoking destination/delegate permission does not invalidate reply to previously assigned branch',async()=>{
  const h=fixture();await h.act('B',create());await h.act('C',delegate('r1',1));h.flags.grants={c:[],d:[]};await h.act('D',reply('r2',2));await h.act('C',reply('r1',3));assert.equal(h.state().referrals[0].status,'REPLIED');
});
test('CAS and second audit failure roll back complete delegation batch',async()=>{
  for(const flags of [{casFail:true},{failAt:3}]){const h=fixture();await h.act('B',create());const before=h.state();Object.assign(h.flags,flags);await assert.rejects(h.act('C',delegate('r1',1,[target('d'),target('e')])));assert.deepEqual(h.state(),before);}
});
test('depth limit blocks new child but never blocks reply, and count limit does not change existing branches',async()=>{
  const h=fixture();await h.act('B',create());for(let n=0;n<7;n++)await h.act(String.fromCharCode(67+n),delegate(`r${n+1}`,n+1,[target(String.fromCharCode(100+n))]));assert.equal(h.state().referrals.length,8);await assert.rejects(h.act('J',delegate('r8',8,[target('k')])),{statusCode:409});await h.act('J',reply('r8',8));
  const q=fixture();await q.act('B',create());q.patch(s=>{for(let n=0;n<199;n++)s.referrals.push({id:`old${n}`,letterId:'letter',status:'REPLIED'});});await assert.rejects(q.act('C',delegate('r1',1)),{statusCode:409});await q.act('C',reply('r1',1));
});
test('malformed or cross-letter parent chains fail before writes; parser cannot inject actor or parent on original create',async()=>{
  for(const patch of [r=>{r.parentReferralId='r1';},r=>{r.parentReferralId='other';},r=>{r.fromAssignmentId='f';}]){const h=fixture();await h.act('B',create());h.patch(s=>patch(s.referrals[0]));const before=h.state();await assert.rejects(h.act('C',delegate('r1',1)),{statusCode:409});assert.deepEqual(h.state(),before);}
  for(const raw of [{...delegate('r1',1),assignmentId:'c'},{...create(),parentReferralId:'r1'},delegate('../bad',1)])assert.throws(()=>parallel.parseParallelCommand(raw,new Date()));
});
test('tree ordering handles children before parents and malformed cycle without omitting rows',()=>{
  const rows=[{id:'x',parentReferralId:'a'},{id:'b'},{id:'a'},{id:'y',parentReferralId:'x'},{id:'z',parentReferralId:'z'}];const copy=structuredClone(rows);assert.deepEqual(parallel.orderReferralTree(rows).map(({row,depth})=>[row.id,depth]),[['b',0],['a',0],['x',1],['y',2],['z',0]]);assert.deepEqual(rows,copy);
});
test('migration is additive, no default grant; UI forwards branch id and exact version; oversight shares tree',()=>{
  const sql=read('prisma/migrations/20261128160000_correspondence_nested_referrals/migration.sql');assert.match(sql,/ADD COLUMN "parentReferralId" TEXT/);assert.match(sql,/ON DELETE RESTRICT/);assert.doesNotMatch(sql,/\b(?:DROP|TRUNCATE|DELETE FROM|RolePermission)\b/i);assert.match(sql,/correspondence\.referral\.delegate/);
  const ui=read('components/correspondence/parallel-referrals.tsx');assert.match(ui,/orderReferralTree\(referrals\)/);assert.match(ui,/pendingChildren\.has\(r.id\)/);assert.match(ui,/key=\{`\$\{r.id\}:\$\{version\}`\}/);assert.match(read('app/(erp)/correspondence/page.tsx'),/kind:"DELEGATE",expectedVersion:selected.version,parentReferralId,targets/);assert.match(read('app/(erp)/correspondence/oversight/page.tsx'),/ParallelReferralList/);assert.match(read('app/api/correspondence/[id]/targets/route.ts'),/authenticateRequest\(request\)/);
});
