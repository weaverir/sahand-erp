const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function load(file, imports = {}) {
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
  assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), [], file);
  const sandboxModule = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)((key) => {
    if (!(key in imports)) throw new Error(`Unexpected import: ${key}`);
    return imports[key];
  }, sandboxModule, sandboxModule.exports);
  return sandboxModule.exports;
}
const directory = load('modules/sales/customer-directory-policy.ts');
const profile = load('modules/sales/customer-profile-policy.ts', { './customer-directory-policy': directory });
const policy = load('modules/sales/customer-activity-policy.ts', { './customer-directory-policy': directory });
const followUpPolicy = load('modules/sales/customer-follow-up-policy.ts', { './customer-directory-policy': directory });
const all = { allowed: true, scopes: ['ALL'] }, own = { allowed: true, scopes: ['OWN'] }, share = { allowed: true, scopes: ['ASSIGNED'] }, deny = { allowed: false, scopes: ['ALL'] };
const raw = { requestId: '01234567-0123-4123-8123-012345678901', type: 'CALL_OUT', outcome: 'FOLLOW_UP', subject: ' پیگیری ', notes: ' شرح ', day: '2024-01-02', time: '12:30', followUpDay: '2024-01-03' };
const now = new Date('2024-01-03T00:00:00Z');
const status = code => e => e instanceof directory.CustomerDirectoryError && e.statusCode === code;
function setup(opts = {}) {
  const calls = [];
  const log = (key, arg) => calls.push([key, arg]);
  const tx = {
    customer: { findFirst: async arg => { log('customer', arg); return opts.missing ? null : { id: 'c1', code: 'C1', name: 'مشتری', isActive: !opts.inactive }; } },
    customerCrmActivity: {
      count: async arg => { log('count', arg); return opts.count ?? 52; },
      findMany: async arg => { log('rows', arg); return []; },
      findFirst: async arg => { log('latest', arg); return { occurredAt: now }; },
      findUnique: async arg => { log('previous', arg); return opts.previous ?? null; },
      create: async arg => { log('create', arg); if (opts.error) throw { code: opts.error }; return { id: 'a1' }; },
    },
    customerCrmFollowUp: { create: async arg => { log('followUpCreate', arg); return { id: 'f1' }; } },
    customerCrmFollowUpEvent: { create: async arg => { log('followUpEvent', arg); } },
    auditLog: { create: async arg => { log('audit', arg); } },
  };
  const service = load('modules/sales/customer-activity-service.ts', {
    'server-only': {}, '@/libs/prisma': { prisma: { $transaction: async (fn, config) => { log('transaction', config); return fn(tx); } } },
    '@/modules/permissions/access-control': { checkPermission: async (args, db) => { assert.equal(db, tx); log('permission', args); return opts.grants?.[args.permission] ?? all; } },
    './customer-directory-policy': directory, './customer-profile-policy': profile, './customer-activity-policy': policy, './customer-follow-up-policy': followUpPolicy,
  });
  return { calls, service };
}
const of = (calls, key) => calls.filter(c => c[0] === key).map(c => c[1]);
test('activity parser validates types, trims notes and converts Tehran time independently of client timezone', () => {
  const input = policy.parseActivity(raw, now);
  assert.equal(input.subject, 'پیگیری'); assert.equal(input.notes, 'شرح');
  assert.equal(input.occurredAt.toISOString(), '2024-01-02T09:00:00.000Z');
  assert.equal(input.followUpOn.toISOString(), '2024-01-03T00:00:00.000Z');
});
test('invalid dates, future events, missing follow-up, invalid enum, UUID and overlong notes rejected', () => {
  for (const bad of [{ day: '2024-02-30' }, { day: '2024-01-04' }, { day: '2022-01-01' }, { time: '24:00' }, { followUpDay: '' }, { followUpDay: '2024-01-01' }, { type: 'constructor' }, { outcome: 'UNKNOWN' }, { requestId: 'abc' }, { notes: 'x'.repeat(4001) }, { subject: ' ' }, { actor: 'forged' }]) assert.throws(() => policy.parseActivity({ ...raw, ...bad }, now), status(400));
  assert.equal(policy.parseActivity({ ...raw, outcome: 'COMPLETED', followUpDay: '' }, now).followUpOn, null);
});
test('page parameters bounded and strict', () => {
  assert.equal(policy.parseActivityPage({}), 1); assert.equal(policy.parseActivityPage({page:'2'}), 2);
  for(const bad of [{page:'0'},{page:'99999999'},{page:['1']},{q:'x'}]) assert.throws(() => policy.parseActivityPage(bad), status(400));
});
for(const grants of [{[directory.CUSTOMER_VIEW]:deny},{[policy.ACTIVITY_VIEW]:deny},{[directory.CUSTOMER_VIEW]:own,[policy.ACTIVITY_VIEW]:share},{[policy.ACTIVITY_VIEW]:{allowed:true,scopes:['DEPARTMENT']}}]) {
  test(`incompatible read scopes deny before customer or activity lookup ${JSON.stringify(grants)}`, async () => {
    const {calls,service}=setup({grants});
    await assert.rejects(service.readCustomerActivities('u1','c1',1),status(403));
    assert.equal(of(calls,'customer').length,0); assert.equal(of(calls,'rows').length,0);
  });
}
test('scoped read uses owner predicate, bounded history and cannot widen through global activity grant', async () => {
  const {calls,service}=setup({grants:{[directory.CUSTOMER_VIEW]:own}});
  const data=await service.readCustomerActivities('u1','c1',99);
  assert.equal(data.page,3); assert.equal(data.canCreate,true);
  assert.deepEqual(of(calls,'customer')[0].where,{id:'c1',crmAssignment:{is:{ownerUserId:'u1'}}});
  assert.deepEqual(of(calls,'count')[0].where,{customerId:'c1'});
  assert.equal(of(calls,'rows')[0].skip,50); assert.equal(of(calls,'rows')[0].take,25);
});
test('shared scope uses share predicate and OWN-only write cannot create',async()=>{
  const {calls,service}=setup({grants:{[directory.CUSTOMER_VIEW]:share,[policy.ACTIVITY_CREATE]:own}});
  const data=await service.readCustomerActivities('u1','c1',1);
  assert.equal(data.canCreate,false);
  assert.deepEqual(of(calls,'customer')[0].where,{id:'c1',crmAssignment:{is:{shares:{some:{userId:'u1'}}}}});
  await assert.rejects(service.createCustomerActivity('u1','c1',raw),status(403));
  assert.equal(of(calls,'create').length,0);
});
test('missing or inaccessible customer blocks history and summary',async()=>{
  const {calls,service}=setup({missing:true});
  await assert.rejects(service.readCustomerActivities('u1','c1',1),status(404));
  assert.equal(await service.customerActivitySummary('u1','c1'),null);
  assert.equal(of(calls,'count').length,0); assert.equal(of(calls,'latest').length,0);
});
test('summary hides activity when independent view permission missing',async()=>{
  const {calls,service}=setup({grants:{[policy.ACTIVITY_VIEW]:deny}});
  assert.equal(await service.customerActivitySummary('u1','c1'),null);
  assert.equal(of(calls,'latest').length,0);
});
test('FOLLOW_UP outcome is unavailable without intersecting follow-up view and update grants',async()=>{
  const grants={ [policy.ACTIVITY_CREATE]:all, [policy.ACTIVITY_VIEW]:all, [directory.CUSTOMER_VIEW]:all, ['./unused']:deny };
  grants['sales.customer_followup.view']=deny;
  const {calls,service}=setup({grants});
  await assert.rejects(service.createCustomerActivity('u1','c1',raw),status(403));
  assert.equal(of(calls,'create').length,0);
  const read=await service.readCustomerActivities('u1','c1',1);
  assert.equal(read.canCreateFollowUp,false);
});
test('inactive customer is read-only and no writes occur',async()=>{
  const {calls,service}=setup({inactive:true});
  assert.equal((await service.readCustomerActivities('u1','c1',1)).canCreate,false);
  await assert.rejects(service.createCustomerActivity('u1','c1',raw),status(409));
  assert.equal(of(calls,'create').length,0);
});
test('new activity records authenticated actor, customer and audit in same serializable transaction',async()=>{
  const {calls,service}=setup({grants:{[policy.ACTIVITY_CREATE]:own}});
  assert.deepEqual(await service.createCustomerActivity('u1','c1',raw),{id:'a1'});
  assert.equal(of(calls,'transaction')[0].isolationLevel,'Serializable');
  const data=of(calls,'create')[0].data;
  assert.equal(data.createdById,'u1'); assert.equal(data.customerId,'c1');
  assert.deepEqual(of(calls,'customer')[0].where,{id:'c1',crmAssignment:{is:{ownerUserId:'u1'}}});
  assert.equal(of(calls,'audit').find(x => x.data.entityType === 'CustomerCrmActivity').data.entityId,'a1');
  assert.equal(of(calls,'audit').find(x => x.data.entityType === 'CustomerCrmActivity').data.details.notes,undefined);
  assert.equal(of(calls,'followUpCreate')[0].data.activityId,'a1');
  assert.equal(of(calls,'followUpCreate')[0].data.assignedToId,'u1');
  assert.equal(of(calls,'followUpCreate')[0].data.dueOn.toISOString(),'2024-01-03T00:00:00.000Z');
  assert.equal(of(calls,'followUpEvent')[0].data.followUpId,'f1');
});
test('activity without FOLLOW_UP outcome does not create a follow-up record',async()=>{
  const {calls,service}=setup({grants:{[policy.ACTIVITY_CREATE]:own}});
  const completed={...raw,outcome:'COMPLETED',followUpDay:''};
  await service.createCustomerActivity('u1','c1',completed);
  assert.equal(of(calls,'followUpCreate').length,0);
  assert.equal(of(calls,'followUpEvent').length,0);
});
test('identical retry is idempotent and changed replay is rejected',async()=>{
  const previous={...policy.parseActivity(raw,now),id:'old',customerId:'c1',createdById:'u1'};
  const {calls,service}=setup({previous});
  assert.deepEqual(await service.createCustomerActivity('u1','c1',raw),{id:'old'});
  await assert.rejects(service.createCustomerActivity('u1','c1',{...raw,subject:'different'}),status(409));
  await assert.rejects(service.createCustomerActivity('u2','c1',raw),status(409));
  assert.equal(of(calls,'create').length,0); assert.equal(of(calls,'audit').length,0);
});
test('database concurrency errors are safe conflicts and no audit is written after failed create',async()=>{
  for(const error of ['P2002','P2034','P2003']) {
    const {calls,service}=setup({error}); await assert.rejects(service.createCustomerActivity('u1','c1',raw),status(409)); assert.equal(of(calls,'audit').length,0);
  }
});
test('migration additive, no role grants and fresh seed registration',()=>{
  const sql=read('prisma/migrations/20261203090000_customer_crm_activity/migration.sql');
  assert.match(sql,/CREATE TABLE "CustomerCrmActivity"/); assert.doesNotMatch(sql,/ALTER TABLE|DROP TABLE|INSERT INTO "RolePermission"/i);
  assert.match(sql,/sales\.customer_activity\.view/); assert.match(sql,/sales\.customer_activity\.create/);
  assert.match(read('prisma/schema.prisma'),/crmActivities CustomerCrmActivity\[\]/); assert.match(read('prisma/seed.ts'),/sales\.customer_activity\.\$\{action\}/);
});
test('new and modified pages parse and enforce server access',()=>{
  const base='app/(erp)/sales/customers/[id]';
  for(const file of [`${base}/activities/actions.ts`,`${base}/activities/activity-form.tsx`,`${base}/activities/page.tsx`,`${base}/page.tsx`]) {
    const out=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX},reportDiagnostics:true,fileName:file}); assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error),[],file);
  }
  assert.match(read(`${base}/activities/actions.ts`),/requirePagePermission\(CUSTOMER_VIEW\)/);
  assert.match(read(`${base}/activities/page.tsx`),/readCustomerActivities\(user.id/);
  assert.match(read(`${base}/page.tsx`),/customerActivitySummary\(user.id/);
});
