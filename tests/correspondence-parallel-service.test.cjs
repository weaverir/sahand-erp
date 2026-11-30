const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(file, imports) {
  const out = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const m = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)(id => { assert.ok(Object.hasOwn(imports, id), id); return imports[id]; }, m, m.exports);
  return m.exports;
}
const policy = load('modules/correspondence/policy.ts', {});
const parallel = load('modules/correspondence/parallel-policy.ts', {'./policy': policy});
const scopePolicy = load('modules/correspondence/referral-scope.ts', {'./policy':policy});
const assignments = [{id:'manager',userId:'m'}, {id:'sender',userId:'s'}, {id:'warehouse',userId:'w'}, {id:'finance',userId:'f'}, {id:'same-user',userId:'w'}].map(a => ({...a, user:{fullName:a.userId}, organizationUnit:{name:a.id}, organizationUnitId:a.id, managerAssignmentId:null}));
const target = (assignmentId, dueAt = null) => ({assignmentId,note:'Please respond',dueAt});
const create = (targets = [target('warehouse'),target('finance')], expectedVersion = 0) => ({kind:'CREATE',expectedVersion,assignmentId:'manager',targets});
const reply = (referralId,expectedVersion) => ({kind:'REPLY',referralId,expectedVersion,note:'Done'});
function fixture(opts = {}) {
  const graph = opts.graph || assignments;
  let state = {letter:{id:'letter',senderUserId:'s',senderAssignmentId:'sender',currentReviewerAssignmentId:'manager',status:'PENDING',version:0}, referrals:[], actions:[]};
  const active = (a,where) => (!opts.inactive || a.id !== opts.inactive) && (!where.userId || a.userId === where.userId) && (!where.id || (typeof where.id === 'string' ? a.id === where.id : where.id.in.includes(a.id)));
  const prisma = {$transaction:async(fn,settings)=>{
    assert.equal(settings.isolationLevel,'Serializable');
    const draft = structuredClone(state);
    const tx = {
      correspondenceDestinationRule:{findMany:async({where})=> (opts.destinationRules??[]).filter(r=>r.assignmentId===where.assignmentId)},
      correspondenceLetter:{findUnique:async({where})=>where.id===draft.letter.id?structuredClone(draft.letter):null,updateMany:async({where,data})=>{
        if(opts.casFail || Object.entries(where).some(([k,v])=>draft.letter[k]!==v))return {count:0};
        const {version,...rest}=data;Object.assign(draft.letter,rest);draft.letter.version+=version.increment;return {count:1};
      }},
      employeeAssignment:{findFirst:async({where})=>graph.find(a=>active(a,where))??null,findMany:async({where})=>graph.filter(a=>active(a,where))},
      correspondenceReferral:{count:async({where})=>draft.referrals.filter(r=>Object.entries(where).every(([k,v])=>r[k]===v)).length,create:async({data})=>{draft.referrals.push({id:`r${draft.referrals.length+1}`,status:'PENDING',...data});},findFirst:async({where})=>draft.referrals.find(r=>Object.entries(where).every(([k,v])=>r[k]===v))??null,updateMany:async({where,data})=>{const r=draft.referrals.find(r=>Object.entries(where).every(([k,v])=>r[k]===v));if(!r)return {count:0};Object.assign(r,data);return {count:1};}},
      correspondenceHistory:{create:async({data})=>{if(opts.auditFail)throw Error('audit failed');draft.actions.push(data);}}
    };
    const result=await fn(tx);state=draft;return result;
  }};
  const service=load('modules/correspondence/service.ts',{'server-only':{},'@/libs/prisma':{prisma},'@/generated/prisma/client':{Prisma:{TransactionIsolationLevel:{Serializable:'Serializable'}},EmployeeAssignmentStatus:{ACTIVE:'ACTIVE'}},'./policy':policy,'./parallel-policy':parallel,'./referral-scope':scopePolicy,'@/modules/permissions/access-control':{checkPermission:async ({userId,assignmentId,permission},tx)=>{assert.equal(userId,'m');assert.equal(assignmentId,'manager');assert.ok(tx.employeeAssignment);return {allowed:!opts.grants || opts.grants.includes(permission),scopes:opts.scopes||['ALL'],activeAssignmentId:opts.wrongAssignment?'other':assignmentId,isSystemAdmin:!!opts.admin};}}});
  return {act:(actor,command,letter='letter')=>service.actOnParallelReferrals(actor,letter,command),legacy:(actor,decision,version,targetAssignmentId)=>service.decideLetter(actor,'letter',{assignmentId:'manager',decision,note:'Final',expectedVersion:version,targetAssignmentId}),targets:()=>service.listReferralTargets('m','letter'),state:()=>structuredClone(state)};
}
test('parallel branches have independent notes and deadlines, retain reviewer, audit every branch',async()=>{const h=fixture();const due='2099-01-02T20:29:59.999Z';assert.deepEqual(await h.act('m',create([target('warehouse',due),{...target('finance'),note:'Other note'}])),{version:1});const s=h.state();assert.equal(s.letter.currentReviewerAssignmentId,'manager');assert.equal(s.letter.status,'PENDING');assert.equal(s.referrals.length,2);assert.equal(s.referrals[0].dueAt.toISOString(),due);assert.equal(s.referrals[1].note,'Other note');assert.equal(s.actions.length,2);assert.ok(s.actions.every(a=>a.action==='PARALLEL_REFERRED'));});
test('one reply cannot close letter; all replies unlock coordinator final response',async()=>{const h=fixture();await h.act('m',create());await h.act('w',reply('r1',1));assert.equal(h.state().letter.status,'PENDING');assert.equal(h.state().referrals[1].status,'PENDING');for(const decision of ['REPLY_AND_CLOSE','REJECT','CLOSE_AT_TOP','APPROVE_AND_FORWARD','REFER'])await assert.rejects(h.legacy('m',decision,2),{code:'OPEN_REFERRALS'});await h.act('f',reply('r2',2));assert.equal(h.state().letter.status,'PENDING');await h.legacy('m','REPLY_AND_CLOSE',3);assert.equal(h.state().letter.status,'CLOSED');assert.equal(h.state().actions.at(-1).action,'REPLIED');});
test('parallel batch cannot be restarted until all replies; subsequent batch keeps history',async()=>{const h=fixture();await h.act('m',create());await assert.rejects(h.act('m',create(undefined,1)),{code:'OPEN_REFERRALS'});await h.act('w',reply('r1',1));await h.act('f',reply('r2',2));await h.act('m',create([target('warehouse')],3));assert.equal(h.state().referrals.length,3);assert.equal(h.state().referrals[0].status,'REPLIED');});
test('unauthorized creator or foreign target cannot change state',async()=>{const h=fixture();await assert.rejects(h.act('s',create()),{statusCode:403});await assert.rejects(h.act('w',create()),{statusCode:403});await h.act('m',create());const before=h.state();await assert.rejects(h.act('f',reply('r1',1)),{statusCode:403});await assert.rejects(h.act('m',reply('r1',1)),{statusCode:403});await assert.rejects(h.act('w',reply('r1',1),'other'),{statusCode:403});assert.deepEqual(h.state(),before);});
test('stale and repeated replies fail without altering another branch',async()=>{const h=fixture();await h.act('m',create());await h.act('w',reply('r1',1));const before=h.state();await assert.rejects(h.act('f',reply('r2',1)),{code:'STALE_VERSION'});await assert.rejects(h.act('w',reply('r1',2)),{statusCode:409});assert.deepEqual(h.state(),before);await h.act('f',reply('r2',2));});
for(const [name,targets] of [['self',[target('manager')]],['sender',[target('sender')]],['same user',[target('warehouse'),target('same-user')]],['missing',[target('missing')]],['duplicate',[target('warehouse'),target('warehouse')]]])test(`invalid ${name} target is atomic`,async()=>{const h=fixture();await assert.rejects(h.act('m',create(targets)));assert.equal(h.state().letter.version,0);assert.equal(h.state().referrals.length,0);});
test('inactive target prevents entire batch',async()=>{const h=fixture({inactive:'finance'});await assert.rejects(h.act('m',create()),{statusCode:400});assert.equal(h.state().referrals.length,0);});
for(const opts of [{auditFail:true},{casFail:true}])test('failed audit or CAS leaves no partial state '+JSON.stringify(opts),async()=>{const h=fixture(opts);await assert.rejects(h.act('m',create()));assert.equal(h.state().letter.version,0);assert.equal(h.state().referrals.length,0);assert.equal(h.state().actions.length,0);});
test('strict input rejects injected actor/status, invalid date, empty notes, bad version, and too many targets',()=>{const now=new Date('2026-11-26T00:00:00Z');for(const raw of [{...create(),actor:'x'},{...reply('r1',0),status:'CLOSED'},create([target('warehouse','2027-02-30T20:00:00.000Z')]),create([target('warehouse','2020-01-01T00:00:00.000Z')]),create([{...target('warehouse'),note:' '}]),create(undefined,-1),create(Array.from({length:11},(_,i)=>target(`t${i}`)))])assert.throws(()=>parallel.parseParallelCommand(raw,now));});
test('migration is additive and keeps history; routes use auth and origin; oversight read-only',()=>{const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');const sql=read('prisma/migrations/20261126120000_office_parallel_referrals/migration.sql');assert.doesNotMatch(sql,/\b(?:DROP|DELETE|TRUNCATE)\s+(?:TABLE|FROM|TYPE)/i);assert.match(sql,/ON DELETE RESTRICT/);const route=read('app/api/correspondence/[id]/referrals/route.ts');assert.match(route,/assertSameOriginRequest\(request\)/);assert.match(route,/authenticateRequest\(request\)/);assert.doesNotMatch(read('app/api/correspondence/oversight/route.ts'),/export async function POST/);});
test('information referrals require no reply, stay visible in history and never block final response',async()=>{const h=fixture();await h.act('m',create([{...target('warehouse'),referralKind:'INFORMATION',priority:'URGENT'}, {...target('finance'),referralKind:'REVIEW'}]));let s=h.state();assert.equal(s.referrals[0].status,'INFORMATIONAL');assert.equal(s.referrals[0].priority,'URGENT');assert.equal(s.referrals[1].kind,'REVIEW');await assert.rejects(h.act('w',reply('r1',1)),{statusCode:409});await assert.rejects(h.legacy('m','REPLY_AND_CLOSE',1),{code:'OPEN_REFERRALS'});await h.act('f',reply('r2',1));await h.legacy('m','REPLY_AND_CLOSE',2);s=h.state();assert.equal(s.letter.status,'CLOSED');assert.equal(s.referrals[0].status,'INFORMATIONAL');});
test('informational-only batch can close without claiming read receipt',async()=>{const h=fixture();await h.act('m',create([{...target('warehouse'),referralKind:'INFORMATION'}]));await h.legacy('m','REPLY_AND_CLOSE',1);assert.equal(h.state().letter.status,'CLOSED');assert.equal(h.state().referrals[0].response,undefined);});
test('interim reply is versioned, keeps pending and appends every response to history',async()=>{const h=fixture();await h.act('m',create([target('warehouse')]));const interim={...reply('r1',1),kind:'INTERIM_REPLY',note:'Checking stock'};await assert.rejects(h.act('f',interim),{statusCode:403});await h.act('w',interim);assert.equal(h.state().referrals[0].status,'PENDING');assert.equal(h.state().referrals[0].interimResponse,'Checking stock');assert.equal(h.state().actions.at(-1).action,'REFERRAL_INTERIM_REPLIED');await assert.rejects(h.legacy('m','REPLY_AND_CLOSE',2),{code:'OPEN_REFERRALS'});await assert.rejects(h.act('w',interim),{code:'STALE_VERSION'});await h.act('w',{...interim,expectedVersion:2,note:'Still checking'});await h.act('w',reply('r1',3));assert.equal(h.state().actions.filter(a=>a.action==='REFERRAL_INTERIM_REPLIED').length,2);assert.equal(h.state().referrals[0].interimResponse,'Still checking');assert.equal(h.state().referrals[0].status,'REPLIED');await assert.rejects(h.act('w',{...interim,expectedVersion:4}),{statusCode:409});});
test('legacy parser defaults and typed input fail closed',()=>{const now=new Date('2026-11-26T00:00:00.000Z');const t=parallel.parseParallelCommand(create([target('warehouse')]),now).targets[0];assert.equal(t.referralKind,'ACTION');assert.equal(t.priority,'NORMAL');for(const fields of [{referralKind:'UNKNOWN'},{referralKind:null},{priority:'EMERGENCY'},{priority:null},{referralKind:'INFORMATION',dueAt:'2099-01-02T20:29:59.999Z'},{requiresResponse:false},{status:'REPLIED'}])assert.throws(()=>parallel.parseParallelCommand(create([{...target('warehouse'),...fields}]),now));});
test('deadline states use exact boundary and exclude nonpending referrals',()=>{const now=new Date('2026-11-26T00:00:00.000Z');for(const [status,delta,expected] of [['PENDING',-1,'OVERDUE'],['PENDING',0,'OVERDUE'],['PENDING',1,'DUE_SOON'],['PENDING',86400000,'DUE_SOON'],['PENDING',86400001,'NONE'],['REPLIED',-1,'NONE'],['INFORMATIONAL',-1,'NONE']])assert.equal(parallel.referralDeadlineState({status,dueAt:new Date(+now+delta)},now),expected);assert.equal(parallel.referralDeadlineState({status:'PENDING',dueAt:null},now),'NONE');});
test('new migration retains existing columns and rows; oversight is read-only and uses pending deadlines',()=>{const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');const sql=read('prisma/migrations/20261126130000_office_referral_details/migration.sql');assert.doesNotMatch(sql,/\b(?:DROP\s+(?:TABLE|COLUMN|TYPE)|DELETE\s+FROM|TRUNCATE)\b/i);assert.match(sql,/DEFAULT 'ACTION'/);assert.match(sql,/DEFAULT 'NORMAL'/);const route=read('app/api/correspondence/oversight/route.ts');assert.match(route,/authorizeGlobalRequest/);assert.match(route,/status: "PENDING" as const, dueAt: \{ lte: now \}/);assert.doesNotMatch(route,/export async function POST/);const ui=read('components/correspondence/parallel-referrals.tsx');assert.match(ui,/JalaliDatePicker/);assert.match(ui,/INTERIM_REPLY/);});

const chainGraph = [
  ...assignments.map(a => ({...a, organizationUnitId: a.id === 'sender' || a.id === 'manager' ? 'prod' : 'warehouse', managerAssignmentId: a.id === 'manager' ? 'prod-head' : a.id === 'sender' ? 'manager' : null})),
  ...[{id:'prod-head',userId:'head',organizationUnitId:'prod',managerAssignmentId:'ceo'}, {id:'ceo',userId:'chief',organizationUnitId:'hq',managerAssignmentId:null}, {id:'assistant',userId:'a',organizationUnitId:'prod',managerAssignmentId:'manager'}, {id:'peer',userId:'p',organizationUnitId:'prod',managerAssignmentId:'prod-head'}, {id:'chief-alt',userId:'chief',organizationUnitId:'warehouse',managerAssignmentId:null}].map(a=>({...a,user:{fullName:a.userId},organizationUnit:{name:a.organizationUnitId}}))
];
test('chain directory by default lists only direct superior; all other destinations fail before writes',async()=>{
  const h=fixture({graph:chainGraph,grants:[]});assert.deepEqual((await h.targets()).map(a=>a.id),['prod-head']);
  for(const id of ['ceo','warehouse','assistant','peer','chief-alt']) { await assert.rejects(h.act('m',create([target(id)])),{statusCode:403}); await assert.rejects(h.legacy('m','REFER',0,id),{statusCode:403}); }
  assert.equal(h.state().letter.version,0);assert.equal(h.state().actions.length,0);await h.legacy('m','APPROVE_AND_FORWARD',0);assert.equal(h.state().letter.currentReviewerAssignmentId,'prod-head');
});
test('cross-unit permission does not permit skipping superiors or using their alternate assignments',async()=>{
  const h=fixture({graph:chainGraph,grants:['correspondence.referral.cross_unit']});const ids=(await h.targets()).map(a=>a.id);assert.ok(ids.includes('warehouse'));for(const id of ['ceo','chief-alt','assistant','peer'])assert.ok(!ids.includes(id));await assert.rejects(h.act('m',create([target('warehouse'),target('ceo')])),{statusCode:403});assert.equal(h.state().referrals.length,0);await h.act('m',create([target('warehouse')]));assert.equal(h.state().referrals[0].targetAssignmentId,'warehouse');
});
test('sequential referral uses same destination permission and same existing CAS/history',async()=>{
  const h=fixture({graph:chainGraph,grants:['correspondence.referral.cross_unit']});await h.legacy('m','REFER',0,'warehouse');assert.equal(h.state().letter.currentReviewerAssignmentId,'warehouse');assert.equal(h.state().actions[0].action,'REFERRED');assert.equal(h.state().letter.version,1);
});
for(const options of [{scopes:['OWN']},{scopes:['DEPARTMENT']},{wrongAssignment:true},{admin:true}])test('unsupported or implicit referral grant denied '+JSON.stringify(options),async()=>{const h=fixture({graph:chainGraph,...options});await assert.rejects(h.act('m',create([target('warehouse')])),{statusCode:403});assert.deepEqual((await h.targets()).map(a=>a.id),['prod-head']);assert.equal(h.state().referrals.length,0);});
test('each extra permission is independent and direct supervisor always reachable',async()=>{
  for(const [action,id] of [['skip_up','ceo'],['down','assistant'],['same_unit','peer']]){const h=fixture({graph:chainGraph,grants:[`correspondence.referral.${action}`]});assert.deepEqual(new Set((await h.targets()).map(a=>a.id)),new Set(['prod-head',id]));await h.act('m',create([target(id)]));assert.equal(h.state().referrals[0].targetAssignmentId,id);}
});

test('selected exact assignment restricts directory, sequential and parallel writes equally',async()=>{
 const options={destinationRules:[{assignmentId:'manager',action:'cross_unit',mode:'SELECTED',unitIds:[],targetAssignmentIds:['warehouse'],version:1}]};
 const h=fixture(options);assert.deepEqual((await h.targets()).map(x=>x.id),['warehouse']);
 const before=h.state();await assert.rejects(h.legacy('m','REFER',0,'same-user'),{statusCode:403});await assert.rejects(h.act('m',create([target('warehouse'),target('finance')])),{statusCode:403});assert.deepEqual(h.state(),before);
 await h.act('m',create([target('warehouse')]));assert.equal(h.state().referrals[0].targetAssignmentId,'warehouse');
 const single=fixture(options);await single.legacy('m','REFER',0,'warehouse');assert.equal(single.state().letter.currentReviewerAssignmentId,'warehouse');
});
test('unit allowlist uses current exact unit; restriction never grants missing permission',async()=>{
 const rule={assignmentId:'manager',action:'cross_unit',mode:'SELECTED',unitIds:['finance'],targetAssignmentIds:[],version:1};
 const h=fixture({destinationRules:[rule]});assert.deepEqual((await h.targets()).map(x=>x.id),['finance']);
 const denied=fixture({destinationRules:[rule],grants:[]});assert.deepEqual(await denied.targets(),[]);await assert.rejects(denied.act('m',create([target('finance')])),{statusCode:403});
 const other=fixture({destinationRules:[{...rule,assignmentId:'another'}]});assert.equal((await other.targets()).length,3);
});
test('new destination restrictions never invalidate previously recorded branch responses',async()=>{
 const destinationRules=[];const h=fixture({destinationRules});await h.act('m',create([target('warehouse')]));destinationRules.push({assignmentId:'manager',action:'cross_unit',mode:'NONE',unitIds:[],targetAssignmentIds:[],version:1});
 await h.act('w',reply('r1',1));assert.equal(h.state().referrals[0].status,'REPLIED');assert.deepEqual(await h.targets(),[]);
});
