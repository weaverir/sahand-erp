const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
function load(file, imports = {}) {
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
  assert.deepEqual(out.diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), []);
  const mockModule = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)((key) => {
    if (!(key in imports)) throw new Error(`Unexpected import: ${key}`);
    return imports[key];
  }, mockModule, mockModule.exports);
  return mockModule.exports;
}
const directory = load('modules/sales/customer-directory-policy.ts');
const profile = load('modules/sales/customer-profile-policy.ts', { './customer-directory-policy': directory });
const assignment = load('modules/sales/customer-assignment-policy.ts', { './customer-directory-policy': directory, './customer-profile-policy': profile });
const policy = load('modules/sales/customer-bulk-assignment-policy.ts', { './customer-directory-policy': directory, './customer-profile-policy': profile });
const grant = (...scopes) => ({ allowed: true, scopes });
const denied = { allowed: false, scopes: ['ALL'] };
const status = (code) => (error) => error instanceof directory.CustomerDirectoryError && error.statusCode === code;
const person = (id) => ({ id, fullName: `نام ${id}`, username: id });
const raw = { items: JSON.stringify([{ customerId: 'c1', revision: 0 }]), ownerUserId: 'owner', reason: ' توزیع مشتریان ' };

function setup(options = {}) {
  const calls = [];
  const log = (name, args) => calls.push([name, args]);
  const tx = {
    user: {
      findFirst: async (args) => { log('owner', args); return options.inactiveOwner ? null : person(args.where.id); },
      findMany: async (args) => { log('users', args); return [person('owner'), person('other')]; },
    },
    customer: {
      count: async (args) => { log('count', args); return options.total ?? 2; },
      findMany: async (args) => { log('customers', args); return options.rows ?? [
        { id: 'c1', name: 'مشتری یک', code: 'C1', isActive: true, crmAssignment: null },
        { id: 'c2', name: 'مشتری دو', code: 'C2', isActive: true, crmAssignment: { revision: 2, ownerUserId: null, shares: [{ userId: 'owner', user: person('owner') }, { userId: 'other', user: person('other') }] } },
      ]; },
    },
    customerCrmAssignment: {
      create: async (args) => { log('createAssignment', args); },
      updateMany: async (args) => { log('updateAssignment', args); return { count: options.casFailure ? 0 : 1 }; },
    },
    customerCrmShare: { deleteMany: async (args) => { log('deleteShare', args); } },
    auditLog: { create: async (args) => { log('audit', args); } },
  };
  const service = load('modules/sales/customer-bulk-assignment-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma: { $transaction: async (fn, config) => { log('transaction', config); return fn(tx); } } },
    '@/modules/permissions/access-control': { checkPermission: async (args, client) => {
      assert.equal(client, tx); log('permission', args);
      if (args.userId === 'manager') return options.managerGrant?.[args.permission] ?? grant('ALL');
      if (args.userId === 'owner') return options.ownerGrant ?? grant('OWN');
      return grant('ASSIGNED');
    } },
    './customer-directory-policy': directory,
    './customer-profile-policy': profile,
    './customer-assignment-policy': assignment,
    './customer-bulk-assignment-policy': policy,
  });
  return { calls, service };
}

test('bulk input normalizes, bounds and validates customer revisions', () => {
  assert.deepEqual(policy.parseBulkCustomerAssignmentInput({ ...raw, items: JSON.stringify([{ customerId: 'c2', revision: 2 }, { customerId: 'c1', revision: 0 }]) }), {
    items: [{ customerId: 'c1', revision: 0 }, { customerId: 'c2', revision: 2 }], ownerUserId: 'owner', reason: 'توزیع مشتریان',
  });
  for (const bad of [
    { items: '[]' }, { items: 'not-json' }, { items: JSON.stringify([{ customerId: 'c1', revision: -1 }]) },
    { items: JSON.stringify([{ customerId: 'c1', revision: 1.5 }]) }, { items: JSON.stringify([{ customerId: '../c1', revision: 0 }]) },
    { items: JSON.stringify([{ customerId: 'c1', revision: 0 }, { customerId: 'c1', revision: 0 }]) },
    { items: JSON.stringify(Array.from({ length: 26 }, (_, i) => ({ customerId: `c${i}`, revision: 0 }))) },
    { ownerUserId: '../owner' }, { reason: '' }, { reason: 'x'.repeat(501) }, { extra: 'unexpected' },
  ]) assert.throws(() => policy.parseBulkCustomerAssignmentInput({ ...raw, ...bad }), status(400));
});

test('bulk query rejects unknown, malformed and oversized parameters', () => {
  assert.deepEqual(policy.parseBulkAssignmentQuery({ q: ' مشتری ', page: '2' }), { q: 'مشتری', page: 2 });
  assert.equal(policy.bulkAssignmentHref({ q: 'مشتری', page: 1 }, 2), '/sales/customers/assignments/bulk?q=%D9%85%D8%B4%D8%AA%D8%B1%DB%8C&page=2');
  for (const rawQuery of [{ page: '0' }, { page: '01' }, { page: '1x' }, { q: 'x'.repeat(101) }, { extra: '1' }]) assert.throws(() => policy.parseBulkAssignmentQuery(rawQuery), status(400));
});

test('manager read requires both global view and assignment grants before customer data', async () => {
  const h = setup({ managerGrant: { [directory.CUSTOMER_VIEW]: grant('ALL'), [assignment.CUSTOMER_ASSIGN]: denied } });
  await assert.rejects(h.service.readBulkAssignmentWorkspace('manager', { q: '', page: 1 }), status(403));
  assert.ok(h.calls.every(([name]) => ['transaction', 'permission'].includes(name)));
});

test('workspace reads only active unassigned customers and offers OWN-eligible active ERP owners', async () => {
  const h = setup();
  const result = await h.service.readBulkAssignmentWorkspace('manager', { q: 'مشتری', page: 1 });
  const where = h.calls.find(([name]) => name === 'customers')[1].where;
  assert.equal(where.AND[0].isActive, true);
  assert.ok(where.AND[0].OR.some((part) => part.crmAssignment?.is === null));
  assert.deepEqual(result.owners.map((owner) => owner.id), ['owner']);
  assert.equal(result.rows[0].revision, 0);
  assert.equal(result.rows[1].revision, 2);
  assert.equal(result.total, 2);
});

test('bulk assignment creates missing assignment, CAS-updates existing unassigned row, removes owner share and audits each customer atomically', async () => {
  const h = setup();
  const result = await h.service.writeBulkCustomerAssignment('manager', { ...raw, items: JSON.stringify([{ customerId: 'c1', revision: 0 }, { customerId: 'c2', revision: 2 }]) });
  assert.deepEqual(result, { assigned: 2, ownerUserId: 'owner' });
  assert.equal(h.calls[0][1].isolationLevel, 'Serializable');
  assert.deepEqual(h.calls.find(([name]) => name === 'createAssignment')[1].data, { customerId: 'c1', ownerUserId: 'owner', revision: 1 });
  assert.deepEqual(h.calls.find(([name]) => name === 'updateAssignment')[1], { where: { customerId: 'c2', revision: 2, ownerUserId: null }, data: { ownerUserId: 'owner', revision: { increment: 1 } } });
  assert.deepEqual(h.calls.find(([name]) => name === 'deleteShare')[1].where, { customerId: 'c2', userId: 'owner' });
  assert.equal(h.calls.filter(([name]) => name === 'audit').length, 2);
  assert.ok(h.calls.filter(([name]) => name === 'audit').every(([, args]) => args.data.details.bulk === true));
});

test('bulk assignment rejects stale, already assigned, inactive or missing customers before writes', async () => {
  const scenarios = [
    { rows: [{ id: 'c1', name: 'A', code: 'C1', isActive: true, crmAssignment: { revision: 1, ownerUserId: null, shares: [] } }] },
    { rows: [{ id: 'c1', name: 'A', code: 'C1', isActive: true, crmAssignment: { revision: 0, ownerUserId: 'someone', shares: [] } }] },
    { rows: [{ id: 'c1', name: 'A', code: 'C1', isActive: false, crmAssignment: null }] },
    { rows: [] },
  ];
  for (const options of scenarios) {
    const h = setup(options);
    await assert.rejects(h.service.writeBulkCustomerAssignment('manager', raw), status(409));
    assert.ok(!h.calls.some(([name]) => ['createAssignment', 'updateAssignment', 'deleteShare', 'audit'].includes(name)));
  }
});

test('bulk assignment rejects inactive or ineligible owner before customer reads', async () => {
  const inactive = setup({ inactiveOwner: true });
  await assert.rejects(inactive.service.writeBulkCustomerAssignment('manager', raw), status(409));
  assert.ok(!inactive.calls.some(([name]) => name === 'customers'));
  const noOwn = setup({ ownerGrant: grant('ASSIGNED') });
  await assert.rejects(noOwn.service.writeBulkCustomerAssignment('manager', raw), status(409));
  assert.ok(!noOwn.calls.some(([name]) => name === 'customers'));
});

test('compare-and-set and database concurrency conflicts fail without partial audit', async () => {
  const h = setup({ casFailure: true });
  await assert.rejects(h.service.writeBulkCustomerAssignment('manager', raw), status(409));
  assert.ok(!h.calls.some(([name]) => name === 'audit'));
  const conflict = setup({ rows: [{ id: 'c1', name: 'A', code: 'C1', isActive: true, crmAssignment: null }] });
  conflict.service = load('modules/sales/customer-bulk-assignment-service.ts', {
    'server-only': {}, '@/libs/prisma': { prisma: { $transaction: async (fn) => fn({
      user: { findFirst: async () => person('owner') }, customer: { findMany: async () => [{ id: 'c1', name: 'A', code: 'C1', isActive: true, crmAssignment: null }] },
      customerCrmAssignment: { create: async () => { throw { code: 'P2002' }; } }, customerCrmShare: { deleteMany: async () => {} }, auditLog: { create: async () => {} },
    }) } }, '@/modules/permissions/access-control': { checkPermission: async (args) => args.userId === 'manager' ? grant('ALL') : grant('OWN') }, './customer-directory-policy': directory, './customer-profile-policy': profile, './customer-assignment-policy': assignment, './customer-bulk-assignment-policy': policy,
  });
  await assert.rejects(conflict.service.writeBulkCustomerAssignment('manager', raw), status(409));
});

test('directory exposes bulk assignment link only to independently authorized global assignment managers', () => {
  const page = read('app/(erp)/sales/customers/page.tsx');
  assert.match(page, /customerAssignmentAllowed\(user\.id\)/);
  assert.match(page, /canAssign && <Link href="\/sales\/customers\/assignments\/bulk"/);
});

test('bulk route, action and UI have server gates and valid TSX syntax', () => {
  const files = [
    'app/(erp)/sales/customers/assignments/bulk/page.tsx',
    'app/(erp)/sales/customers/assignments/bulk/actions.ts',
    'app/(erp)/sales/customers/assignments/bulk/bulk-assignment-form.tsx',
    'modules/sales/customer-bulk-assignment-policy.ts',
    'modules/sales/customer-bulk-assignment-service.ts',
  ];
  for (const file of files) {
    const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
    assert.deepEqual(out.diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error), [], file);
  }
  assert.match(read(files[0]), /readBulkAssignmentWorkspace\(user\.id, query\)/);
  assert.match(read(files[1]), /writeBulkCustomerAssignment\(user\.id, raw\)/);
  assert.match(read(files[2]), /MAX_BULK_CUSTOMER_ASSIGNMENTS/);
});
