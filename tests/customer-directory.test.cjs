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
  const m = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)(key => {
    if (!(key in imports)) throw new Error('Unexpected import: ' + key);
    return imports[key];
  }, m, m.exports);
  return m.exports;
}

const policy = load('modules/sales/customer-directory-policy.ts');

test('customer query defaults, ownership filter validation and safe encoded pagination', () => {
  assert.deepEqual(policy.parseCustomerDirectoryQuery({}), { q: '', status: 'ALL', assignment: 'ALL', page: 1 });
  assert.deepEqual(policy.parseCustomerDirectoryQuery({ customerType: '', categoryId: '', tagId: '', noPurchaseDays: '' }), { q: '', status: 'ALL', assignment: 'ALL', page: 1 });
  const q = policy.parseCustomerDirectoryQuery({ q: '  A&B  ', status: 'INACTIVE', assignment: 'SHARED', page: '2' });
  assert.deepEqual(q, { q: 'A&B', status: 'INACTIVE', assignment: 'SHARED', page: 2 });
  assert.equal(policy.customerDirectoryHref(q, 3), '/sales/customers?q=A%26B&status=INACTIVE&assignment=SHARED&page=3');
  for (const input of [
    { q: ['x', 'y'] }, { q: 'x'.repeat(101) }, { q: 'x\n' }, { status: 'UNKNOWN' },
    { assignment: 'EVERYTHING' }, { page: '0' }, { page: '1.2' },
    { page: '9007199254740992' }, { unexpected: 'x' },
  ]) assert.throws(() => policy.parseCustomerDirectoryQuery(input), policy.CustomerDirectoryError);
});

test('scope normalization and intersection never broaden permissions', () => {
  assert.deepEqual(policy.customerPermissionScopes({ allowed: false, scopes: ['ALL'] }), []);
  assert.deepEqual(policy.customerPermissionScopes({ allowed: true, scopes: ['DEPARTMENT'] }), []);
  assert.deepEqual(policy.customerPermissionScopes({ allowed: true, scopes: ['OWN', 'ASSIGNED'] }), ['OWN', 'ASSIGNED']);
  assert.deepEqual(policy.customerPermissionScopes({ allowed: true, scopes: ['ALL', 'OWN'] }), ['ALL']);
  assert.deepEqual(policy.intersectCustomerScopes(['OWN'], ['ALL']), ['OWN']);
  assert.deepEqual(policy.intersectCustomerScopes(['OWN', 'ASSIGNED'], ['ASSIGNED']), ['ASSIGNED']);
  assert.deepEqual(policy.intersectCustomerScopes(['OWN'], ['ASSIGNED']), []);
  assert.equal(policy.canCreateWithinCustomerScopes(['ASSIGNED']), false);
  assert.equal(policy.canCreateWithinCustomerScopes(['OWN']), true);
});

test('customer access predicates distinguish owner, shared and unassigned records', () => {
  assert.equal(policy.customerAccessWhere('u1', ['ALL']), null);
  assert.deepEqual(policy.customerAccessWhere('u1', ['OWN']), { crmAssignment: { is: { ownerUserId: 'u1' } } });
  assert.deepEqual(policy.customerAccessWhere('u1', ['ASSIGNED']), { crmAssignment: { is: { shares: { some: { userId: 'u1' } } } } });
  assert.deepEqual(policy.customerAccessWhere('u1', ['OWN', 'ASSIGNED']), {
    OR: [
      { crmAssignment: { is: { ownerUserId: 'u1' } } },
      { crmAssignment: { is: { shares: { some: { userId: 'u1' } } } } },
    ],
  });
  assert.deepEqual(policy.customerAssignmentFilterWhere('u1', 'UNASSIGNED'), {
    OR: [
      { crmAssignment: { is: null } },
      { crmAssignment: { is: { ownerUserId: null } } },
    ],
  });
});

test('classification and dormancy query filters are strictly parsed and preserved in links', () => {
  const parsed = policy.parseCustomerDirectoryQuery({ customerType: 'COMPANY', categoryId: 'cat_1', tagId: 'tag_2', noPurchaseDays: '90', page: '2' });
  assert.deepEqual(parsed, { q: '', status: 'ALL', assignment: 'ALL', page: 2, customerType: 'COMPANY', categoryId: 'cat_1', tagId: 'tag_2', noPurchaseDays: 90 });
  assert.equal(policy.customerDirectoryHref(parsed), '/sales/customers?customerType=COMPANY&categoryId=cat_1&tagId=tag_2&noPurchaseDays=90&page=2');
  for (const bad of [
    { customerType: 'OTHER' }, { categoryId: '../x' }, { tagId: ['tag_1', 'tag_2'] },
    { noPurchaseDays: '45' }, { noPurchaseDays: '999999' }, { unexpected: '1' },
  ]) assert.throws(() => policy.parseCustomerDirectoryQuery(bad), e => e instanceof policy.CustomerDirectoryError && e.statusCode === 400);
});

function harness(grant, counts = [40, 40, 30], orderGrant = grant) {
  const calls = [];
  let countIndex = 0;
  const tx = {
    customer: {
      count: async args => { calls.push(['count', args]); return counts[countIndex++] ?? 0; },
      findMany: async args => { calls.push(['findMany', args]); return [{ id: 'c1', code: 'C1', name: 'Customer', phone: null, mobile: null, isActive: true }]; },
    },
  };
  const service = load('modules/sales/customer-directory-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma: { $transaction: async (fn, opts) => { calls.push(['transaction', opts]); return fn(tx); } } },
    '@/modules/permissions/access-control': { checkPermission: async (args, client) => { assert.equal(client, tx); calls.push(['permission', args]); return args.permission === 'sales.sales_order.view' ? orderGrant : grant; } },
    './customer-directory-policy': policy,
  });
  return { calls, service };
}

for (const grant of [
  { allowed: false, scopes: ['ALL'] },
  { allowed: true, scopes: [] },
  { allowed: true, scopes: ['DEPARTMENT'] },
]) test('denied or unsupported scopes cannot read customer data ' + JSON.stringify(grant), async () => {
  const h = harness(grant);
  await assert.rejects(h.service.readCustomerDirectory('user', policy.parseCustomerDirectoryQuery({})), e => e.statusCode === 403);
  assert.deepEqual(h.calls.map(c => c[0]), ['transaction', 'permission']);
});

test('global permission gates all counts and records; counters remain unfiltered by search/status', async () => {
  const h = harness({ allowed: true, scopes: ['ALL'] });
  const result = await h.service.readCustomerDirectory('user', policy.parseCustomerDirectoryQuery({ q: 'ABC', status: 'INACTIVE', page: '999' }));
  assert.deepEqual(h.calls[1], ['permission', { userId: 'user', permission: 'sales.customer.view' }]);
  assert.deepEqual(h.calls[2], ['count', { where: { isActive: true } }]);
  assert.deepEqual(h.calls[3], ['count', { where: { isActive: false } }]);
  const query = h.calls[5][1];
  assert.deepEqual(query.where, h.calls[4][1].where);
  assert.equal(query.where.isActive, false);
  assert.equal(query.where.OR.length, 4);
  assert.equal(query.skip, 25);
  assert.equal(query.take, 25);
  assert.deepEqual(query.orderBy, [{ name: 'asc' }, { id: 'asc' }]);
  assert.deepEqual(Object.keys(query.select).sort(), ['code', 'crmClassification', 'id', 'isActive', 'mobile', 'name', 'phone']);
  assert.equal(result.page, 2);
  assert.equal(result.pageCount, 2);
  assert.equal(result.matching, 30);
  assert.equal(result.active + result.inactive, 80);
  assert.equal(result.capabilities.global, true);
});

test('OWN scope filters all counts and rows by customer owner', async () => {
  const h = harness({ allowed: true, scopes: ['OWN'] });
  const result = await h.service.readCustomerDirectory('owner-1', policy.parseCustomerDirectoryQuery({}));
  const ownWhere = { crmAssignment: { is: { ownerUserId: 'owner-1' } } };
  assert.deepEqual(h.calls[2][1].where, { ...ownWhere, isActive: true });
  assert.deepEqual(h.calls[3][1].where, { ...ownWhere, isActive: false });
  assert.deepEqual(h.calls[4][1].where, ownWhere);
  assert.equal(result.capabilities.own, true);
  assert.equal(result.capabilities.shared, false);
  assert.equal(result.capabilities.label, 'مشتریان من');
});

test('ASSIGNED scope filters only shared customers and never exposes owner-only records', async () => {
  const h = harness({ allowed: true, scopes: ['ASSIGNED'] });
  const result = await h.service.readCustomerDirectory('shared-1', policy.parseCustomerDirectoryQuery({}));
  assert.deepEqual(h.calls[4][1].where, { crmAssignment: { is: { shares: { some: { userId: 'shared-1' } } } } });
  assert.equal(result.capabilities.own, false);
  assert.equal(result.capabilities.shared, true);
  assert.equal(result.capabilities.unassigned, false);
});

test('OWN plus ASSIGNED sees union by default and can narrow to shared customers', async () => {
  const h = harness({ allowed: true, scopes: ['OWN', 'ASSIGNED'] });
  const result = await h.service.readCustomerDirectory('u1', policy.parseCustomerDirectoryQuery({ assignment: 'SHARED' }));
  const access = { OR: [
    { crmAssignment: { is: { ownerUserId: 'u1' } } },
    { crmAssignment: { is: { shares: { some: { userId: 'u1' } } } } },
  ] };
  const shared = { crmAssignment: { is: { shares: { some: { userId: 'u1' } } } } };
  assert.deepEqual(h.calls[4][1].where, { ...access, ...shared });
  assert.equal(result.capabilities.canFilterAssignment, true);
});

test('global user can explicitly filter unassigned customers', async () => {
  const h = harness({ allowed: true, scopes: ['ALL'] });
  await h.service.readCustomerDirectory('manager', policy.parseCustomerDirectoryQuery({ assignment: 'UNASSIGNED' }));
  assert.deepEqual(h.calls[4][1].where, { OR: [
    { crmAssignment: { is: null } },
    { crmAssignment: { is: { ownerUserId: null } } },
  ] });
});

test('unauthorized ownership filters are rejected before counts and rows', async () => {
  for (const [scopes, assignment] of [[['OWN'], 'SHARED'], [['ASSIGNED'], 'OWN'], [['OWN', 'ASSIGNED'], 'UNASSIGNED']]) {
    const h = harness({ allowed: true, scopes });
    await assert.rejects(h.service.readCustomerDirectory('user', policy.parseCustomerDirectoryQuery({ assignment })), e => e.statusCode === 403);
    assert.deepEqual(h.calls.map(c => c[0]), ['transaction', 'permission']);
  }
});

test('classification filters combine with customer scope and dormancy requires global order permission', async () => {
  const h = harness({ allowed: true, scopes: ['OWN'] }, [40, 40, 30], { allowed: true, scopes: ['ALL'] });
  await h.service.readCustomerDirectory('owner-1', policy.parseCustomerDirectoryQuery({ customerType: 'COMPANY', categoryId: 'cat1', tagId: 'tag1', noPurchaseDays: '90' }));
  const matching = h.calls.find(c => c[0] === 'count' && c[1].where?.AND)?.[1].where;
  assert.ok(matching);
  assert.ok(JSON.stringify(matching).includes('owner-1'));
  assert.ok(JSON.stringify(matching).includes('COMPANY'));
  assert.ok(JSON.stringify(matching).includes('cat1'));
  assert.ok(JSON.stringify(matching).includes('tag1'));
  assert.ok(JSON.stringify(matching).includes('salesOrders'));

  const denied = harness({ allowed: true, scopes: ['OWN'] }, [1, 1, 1], { allowed: true, scopes: ['OWN'] });
  await assert.rejects(denied.service.readCustomerDirectory('owner-1', policy.parseCustomerDirectoryQuery({ noPurchaseDays: '30' })), e => e.statusCode === 403);
  assert.deepEqual(denied.calls.map(c => c[0]), ['transaction', 'permission', 'permission']);
});

test('empty result uses real zero count and page one', async () => {
  const h = harness({ allowed: true, scopes: ['ALL'] }, [0, 0, 0]);
  const r = await h.service.readCustomerDirectory('user', policy.parseCustomerDirectoryQuery({ page: '42' }));
  assert.equal(r.matching, 0);
  assert.equal(r.page, 1);
  assert.equal(r.pageCount, 1);
  assert.equal(h.calls[5][1].skip, 0);
});

test('navigation exposes CRM for scoped view permission, not only global scope', () => {
  const shell = fs.readFileSync(path.join(root, 'components/layout/erp-shell.tsx'), 'utf8');
  assert.match(shell, /href: "\/sales\/customers".*permission: "sales\.customer\.view"/);
  const page = fs.readFileSync(path.join(root, 'app/(erp)/sales/customers/page.tsx'), 'utf8');
  assert.match(page, /requirePagePermission\(CUSTOMER_VIEW\)/);
  assert.match(page, /data\.capabilities\.label/);
  assert.match(page, /name="assignment"/);
  assert.match(page, /redirect\("\/forbidden"\)/);
  assert.doesNotMatch(page, /sales\.sales_order\.view|use cache/);
});

test('all changed CRM TypeScript and TSX files parse without syntax diagnostics', () => {
  const files = [
    'modules/sales/customer-directory-policy.ts',
    'modules/sales/customer-directory-service.ts',
    'modules/sales/customer-profile-service.ts',
    'app/(erp)/sales/customers/page.tsx',
    'app/(erp)/sales/customers/[id]/assignment/page.tsx',
    'components/layout/erp-shell.tsx',
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const out = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
      fileName: file,
      reportDiagnostics: true,
    });
    assert.deepEqual(out.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error), [], file);
  }
});

test('scope filtering uses the existing additive CRM assignment relations without schema migration', () => {
  const schema = fs.readFileSync(path.join(root, 'prisma/schema.prisma'), 'utf8');
  assert.match(schema, /model Customer\s*\{[\s\S]*?crmAssignment CustomerCrmAssignment\?/);
  assert.match(schema, /model CustomerCrmAssignment\s*\{[\s\S]*?shares CustomerCrmShare\[\]/);
  assert.match(schema, /model CustomerCrmShare\s*\{[\s\S]*?@@id\(\[customerId, userId\]\)/);
  assert.match(schema, /enum DataScope\s*\{[\s\S]*?ALL[\s\S]*?OWN[\s\S]*?DEPARTMENT[\s\S]*?ASSIGNED/);
});
