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
const policy = load('modules/sales/customer-follow-up-policy.ts', { './customer-directory-policy': directory });
const all = { allowed: true, scopes: ['ALL'] }, own = { allowed: true, scopes: ['OWN'] }, share = { allowed: true, scopes: ['ASSIGNED'] };
const status = code => e => e instanceof directory.CustomerDirectoryError && e.statusCode === code;
const now = new Date('2024-01-03T08:00:00.000Z');
const validCommand = { action: 'RESCHEDULE', expectedVersion: '1', dueOn: '2024-01-04', note: 'هماهنگی با مشتری' };
const serviceCommand = { action: 'RESCHEDULE', expectedVersion: '1', dueOn: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), note: 'هماهنگی با مشتری' };

function setup(opts = {}) {
  const calls = [];
  const log = (key, arg) => calls.push([key, arg]);
  const current = opts.current ?? {
    id: 'f1', customerId: 'c1', assignedToId: 'u1', status: 'OPEN', version: 1,
    dueOn: new Date('2024-01-04T00:00:00.000Z'), customer: { isActive: true },
  };
  const tx = {
    customerCrmFollowUp: {
      count: async arg => { log('count', arg); return opts.count ?? 2; },
      groupBy: async arg => { log(arg.by[0] === 'status' ? 'statusGroup' : 'dayGroup', arg); return arg.by[0] === 'status' ? [{ status: 'OPEN', _count: { _all: 2 } }] : [{ dueOn: new Date('2024-01-04T00:00:00.000Z'), _count: { _all: 2 } }]; },
      findMany: async arg => { log('rows', arg); return opts.rows ?? []; },
      findFirst: async arg => { log('current', arg); return opts.missing ? null : current; },
      updateMany: async arg => { log('updateMany', arg); return { count: opts.casFail ? 0 : 1 }; },
    },
    customerCrmFollowUpEvent: { create: async arg => { log('event', arg); return { id: 'e1' }; } },
    auditLog: { create: async arg => { log('audit', arg); } },
  };
  const service = load('modules/sales/customer-follow-up-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma: { $transaction: async (fn, config) => { log('transaction', config); return fn(tx); } } },
    '@/modules/permissions/access-control': { checkPermission: async (args, db) => { assert.equal(db, tx); log('permission', args); return opts.grants?.[args.permission] ?? all; } },
    './customer-directory-policy': directory,
    './customer-follow-up-policy': policy,
  });
  return { calls, service };
}
const of = (calls, key) => calls.filter(c => c[0] === key).map(c => c[1]);

test('Jalali month range returns contiguous calendar days and adjacent months do not overlap', () => {
  const first = policy.jalaliMonthRange(1405, 9);
  const next = policy.jalaliMonthRange(1405, 10);
  assert.equal(first.days[0].day, 1);
  assert.equal(first.days.at(-1).day, first.days.length);
  assert.equal(first.end.toISOString(), next.start.toISOString());
  assert.ok(first.days.length === 30 || first.days.length === 31);
  assert.equal(first.startWeekday, (first.start.getUTCDay() + 1) % 7);
});

test('Jalali query defaults to Tehran current month and rejects unknown, malformed or out-of-month days', () => {
  const query = policy.parseFollowUpQuery({}, new Date('2026-12-03T07:00:00.000Z'));
  assert.equal(query.year, 1405);
  assert.equal(query.month, 9);
  assert.equal(query.status, 'ALL');
  assert.equal(query.page, 1);
  const month = policy.jalaliMonthRange(1405, 9);
  assert.equal(policy.parseFollowUpQuery({ jy: '1405', jm: '9', day: month.days[0].iso }).day, month.days[0].iso);
  for (const bad of [{ q: 'x' }, { jy: '1390', jm: '9' }, { jy: '1405', jm: '13' }, { status: 'UNKNOWN' }, { page: '0' }, { day: '2026-02-30' }, { jy: '1405', jm: '9', day: policy.jalaliMonthRange(1405, 10).days[0].iso }]) {
    assert.throws(() => policy.parseFollowUpQuery(bad, new Date('2026-12-03T07:00:00.000Z')), status(400));
  }
});

test('month navigation is bounded and crosses year correctly', () => {
  assert.deepEqual(policy.shiftJalaliMonth(1405, 12, 1), { year: 1406, month: 1 });
  assert.deepEqual(policy.shiftJalaliMonth(1406, 1, -1), { year: 1405, month: 12 });
  assert.throws(() => policy.shiftJalaliMonth(1402, 1, -1), status(400));
});

test('follow-up command parsing is strict and requires a reason for reschedule and cancellation', () => {
  const parsed = policy.parseFollowUpCommand(validCommand, now);
  assert.equal(parsed.dueOn.toISOString(), '2024-01-04T00:00:00.000Z');
  assert.equal(parsed.note, 'هماهنگی با مشتری');
  for (const bad of [
    { ...validCommand, action: 'DELETE' },
    { ...validCommand, expectedVersion: '0' },
    { ...validCommand, expectedVersion: '1.2' },
    { ...validCommand, dueOn: '2024-02-30' },
    { ...validCommand, dueOn: '2024-01-02' },
    { ...validCommand, note: '' },
    { ...validCommand, extra: true },
    { action: 'CANCEL', expectedVersion: '1', dueOn: '', note: '' },
  ]) assert.throws(() => policy.parseFollowUpCommand(bad, now), status(400));
  assert.equal(policy.parseFollowUpCommand({ action: 'COMPLETE', expectedVersion: '1', dueOn: '', note: '' }, now).note, 'پیگیری انجام شد.');
});

test('follow-up transitions require current version and OPEN state', () => {
  const current = { status: 'OPEN', version: 1, dueOn: new Date('2024-01-03T00:00:00.000Z') };
  const rescheduled = policy.followUpTransition(current, policy.parseFollowUpCommand(validCommand, now), 'u1', now);
  assert.equal(rescheduled.status, 'OPEN');
  assert.equal(rescheduled.version, 2);
  assert.equal(rescheduled.action, 'RESCHEDULE');
  const completed = policy.followUpTransition(current, policy.parseFollowUpCommand({ action: 'COMPLETE', expectedVersion: '1', dueOn: '', note: '' }, now), 'u1', now);
  assert.equal(completed.status, 'COMPLETED');
  assert.equal(completed.completedById, 'u1');
  assert.throws(() => policy.followUpTransition(current, policy.parseFollowUpCommand({ ...validCommand, expectedVersion: '2' }, now), 'u1', now), status(409));
  assert.throws(() => policy.followUpTransition({ ...current, status: 'COMPLETED' }, policy.parseFollowUpCommand({ action: 'COMPLETE', expectedVersion: '1', dueOn: '', note: '' }, now), 'u1', now), status(409));
});

test('incompatible customer and follow-up scopes deny before follow-up queries', async () => {
  const grants = { [directory.CUSTOMER_VIEW]: own, [policy.FOLLOW_UP_VIEW]: share };
  const { calls, service } = setup({ grants });
  const query = policy.parseFollowUpQuery({ jy: '1402', jm: '10' }, now);
  await assert.rejects(service.readCustomerFollowUps('u1', query), status(403));
  assert.equal(of(calls, 'count').length, 0);
  assert.equal(of(calls, 'rows').length, 0);
});

test('OWN view filters reminders to current user and owned customers', async () => {
  const grants = { [directory.CUSTOMER_VIEW]: own, [policy.FOLLOW_UP_VIEW]: all };
  const { calls, service } = setup({ grants });
  const query = policy.parseFollowUpQuery({ jy: '1402', jm: '10' }, now);
  await service.readCustomerFollowUps('u1', query);
  const where = of(calls, 'count')[0].where;
  assert.ok(JSON.stringify(where).includes('assignedToId'));
  assert.ok(JSON.stringify(where).includes('ownerUserId'));
  assert.equal(of(calls, 'rows')[0].take, 25);
  assert.equal(of(calls, 'dayGroup').length, 1);
  assert.equal(of(calls, 'statusGroup').length, 0);
});

test('ALL view does not add a personal assignee restriction', async () => {
  const { calls, service } = setup();
  const query = policy.parseFollowUpQuery({ jy: '1402', jm: '10' }, now);
  await service.readCustomerFollowUps('u1', query);
  const where = JSON.stringify(of(calls, 'count')[0].where);
  assert.equal(where.includes('assignedToId'), false);
});

test('update uses serializable compare-and-set and writes event plus audit atomically', async () => {
  const { calls, service } = setup();
  const result = await service.updateCustomerFollowUp('u1', 'f1', serviceCommand);
  assert.deepEqual(result, { id: 'f1', customerId: 'c1', status: 'OPEN', version: 2 });
  assert.equal(of(calls, 'transaction')[0].isolationLevel, 'Serializable');
  assert.equal(of(calls, 'updateMany').length, 1);
  assert.equal(of(calls, 'updateMany')[0].data.version, 2);
  assert.equal(of(calls, 'event')[0].data.action, 'RESCHEDULE');
  assert.equal(of(calls, 'event')[0].data.fromDueOn.toISOString(), '2024-01-04T00:00:00.000Z');
  assert.equal(of(calls, 'audit')[0].data.action, 'CUSTOMER_CRM_FOLLOWUP_RESCHEDULE');
});

test('stale or inaccessible follow-up never writes event or audit', async () => {
  const { calls, service } = setup({ current: { id: 'f1', customerId: 'c1', assignedToId: 'u1', status: 'OPEN', version: 2, dueOn: new Date('2024-01-04T00:00:00.000Z'), customer: { isActive: true } } });
  await assert.rejects(service.updateCustomerFollowUp('u1', 'f1', serviceCommand), status(409));
  assert.equal(of(calls, 'updateMany').length, 0);
  assert.equal(of(calls, 'event').length, 0);
  assert.equal(of(calls, 'audit').length, 0);
  const missing = setup({ missing: true });
  await assert.rejects(missing.service.updateCustomerFollowUp('u1', 'f1', serviceCommand), status(404));
  assert.equal(of(missing.calls, 'updateMany').length, 0);
});

test('non-global update permission remains constrained to the current assignee and customer scope', async () => {
  const grants = { [directory.CUSTOMER_VIEW]: own, [policy.FOLLOW_UP_VIEW]: own, [policy.FOLLOW_UP_UPDATE]: share };
  const { calls, service } = setup({ grants });
  await assert.rejects(service.updateCustomerFollowUp('u1', 'f1', serviceCommand), status(403));
  assert.equal(of(calls, 'current').length, 0);
  assert.equal(of(calls, 'updateMany').length, 0);
});

test('inactive customer cannot have follow-up rescheduled but can be closed', async () => {
  const current = { id: 'f1', customerId: 'c1', assignedToId: 'u1', status: 'OPEN', version: 1, dueOn: new Date('2024-01-04T00:00:00.000Z'), customer: { isActive: false } };
  const reschedule = setup({ current });
  await assert.rejects(reschedule.service.updateCustomerFollowUp('u1', 'f1', serviceCommand), status(409));
  assert.equal(of(reschedule.calls, 'updateMany').length, 0);
  const complete = setup({ current });
  await complete.service.updateCustomerFollowUp('u1', 'f1', { action: 'COMPLETE', expectedVersion: '1', dueOn: '', note: '' });
  assert.equal(of(complete.calls, 'updateMany').length, 1);
});

test('migration backfills CRM-04 follow-up dates and registers independent permissions without role grants', () => {
  const sql = read('prisma/migrations/20261203100000_customer_crm_followups/migration.sql');
  assert.match(sql, /CREATE TABLE "CustomerCrmFollowUp"/);
  assert.match(sql, /CREATE TABLE "CustomerCrmFollowUpEvent"/);
  assert.match(sql, /WHERE a\."outcome" = 'FOLLOW_UP'/);
  assert.match(sql, /sales\.customer_followup\.view/);
  assert.match(sql, /sales\.customer_followup\.update/);
  assert.doesNotMatch(sql, /DROP TABLE|TRUNCATE|DELETE FROM "Customer"|INSERT INTO "RolePermission"/i);
  assert.match(read('prisma/schema.prisma'), /crmFollowUps CustomerCrmFollowUp\[\]/);
  assert.match(read('prisma/seed.ts'), /sales\.customer_followup\.\$\{action\}/);
});

test('CRM-05 pages, actions and navigation are server-gated and parse as TSX', () => {
  const files = [
    'modules/sales/customer-follow-up-policy.ts',
    'modules/sales/customer-follow-up-service.ts',
    'modules/sales/customer-activity-service.ts',
    'prisma/seed.ts',
    'app/(erp)/sales/customers/follow-ups/page.tsx',
    'app/(erp)/sales/customers/follow-ups/actions.ts',
    'app/(erp)/sales/customers/follow-ups/follow-up-controls.tsx',
    'app/(erp)/sales/customers/[id]/activities/page.tsx',
    'app/(erp)/sales/customers/[id]/activities/activity-form.tsx',
    'components/layout/erp-shell.tsx',
  ];
  for (const file of files) {
    const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
    assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), [], file);
  }
  assert.match(read('app/(erp)/sales/customers/follow-ups/page.tsx'), /requirePagePermission\(FOLLOW_UP_VIEW\)/);
  assert.match(read('app/(erp)/sales/customers/follow-ups/actions.ts'), /updateCustomerFollowUp\(user\.id/);
  assert.match(read('components/layout/erp-shell.tsx'), /sales\.customer_followup\.view/);
  assert.match(read('components/layout/erp-shell.tsx'), /sales\.customer\.view/);
});
