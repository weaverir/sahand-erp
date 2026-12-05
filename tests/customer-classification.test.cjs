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
  const mockModule = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)((key) => {
    if (!(key in imports)) throw new Error(`Unexpected import: ${key}`);
    return imports[key];
  }, mockModule, mockModule.exports);
  return mockModule.exports;
}
const directory = load('modules/sales/customer-directory-policy.ts');
const profile = load('modules/sales/customer-profile-policy.ts', { './customer-directory-policy': directory });
const policy = load('modules/sales/customer-classification-policy.ts', { './customer-directory-policy': directory, './customer-profile-policy': profile });
const global = { allowed: true, scopes: ['ALL'] };
const own = { allowed: true, scopes: ['OWN'] };
const assigned = { allowed: true, scopes: ['ASSIGNED'] };
const denied = { allowed: false, scopes: [] };
const status = code => error => error instanceof directory.CustomerDirectoryError && error.statusCode === code;
const category = { id: 'cat1', name: 'عمده‌فروش', colorKey: 'blue', isActive: true };
const tag1 = { id: 'tag1', name: 'ویژه', colorKey: 'violet', isActive: true };
const tag2 = { id: 'tag2', name: 'صادرات', colorKey: 'emerald', isActive: true };
const current = { customerType: 'INDIVIDUAL', categoryId: 'cat1', revision: 4, category, tags: [{ tagId: 'tag1', tag: tag1 }] };
const raw = { revision: '4', customerType: 'COMPANY', categoryId: 'cat2', tagIds: JSON.stringify(['tag1', 'tag2']), reason: 'اصلاح گروه مشتری' };

function setup(options = {}) {
  const calls = [];
  const log = (name, args) => calls.push([name, args]);
  const classification = options.current === undefined ? current : options.current;
  const tx = {
    customer: {
      findFirst: async args => { log('customerRead', args); return options.customerMissing ? null : { id: 'c1', code: 'C1', name: 'مشتری یک', isActive: true, crmClassification: classification }; },
    },
    customerCrmCategory: {
      findFirst: async args => { log('categoryFind', args); if ('normalizedName' in args.where) return options.duplicate ? { id: 'existing' } : null; return options.categoryMissing ? null : { id: args.where.id ?? 'cat1' }; },
      findMany: async args => { log('categories', args); return options.categories ?? [category]; },
      findUnique: async args => { log('categoryUnique', args); return options.catalogCurrent ?? { id: args.where.id, updatedAt: new Date('2026-12-01T00:00:00.000Z') }; },
      create: async args => { log('categoryCreate', args); return { id: 'cat-new', name: args.data.name, colorKey: args.data.colorKey }; },
      updateMany: async args => { log('categoryUpdate', args); return { count: options.casFailure ? 0 : 1 }; },
    },
    customerCrmTag: {
      findMany: async args => { log('tags', args); return options.activeTags ?? [tag2]; },
      findUnique: async args => { log('tagUnique', args); return options.catalogCurrent ?? { id: args.where.id, updatedAt: new Date('2026-12-01T00:00:00.000Z') }; },
      findFirst: async args => { log('tagFind', args); return options.duplicate ? { id: 'existing' } : null; },
      create: async args => { log('tagCreate', args); return { id: 'tag-new', name: args.data.name, colorKey: args.data.colorKey }; },
      updateMany: async args => { log('tagUpdate', args); return { count: options.casFailure ? 0 : 1 }; },
    },
    customerCrmClassification: {
      create: async args => { log('classificationCreate', args); },
      updateMany: async args => { log('classificationUpdate', args); return { count: options.casFailure ? 0 : 1 }; },
    },
    customerCrmTagAssignment: {
      deleteMany: async args => { log('tagDelete', args); },
      createMany: async args => { log('tagCreateMany', args); },
    },
    auditLog: { create: async args => { log('audit', args); } },
  };
  const grants = options.grants ?? {};
  const service = load('modules/sales/customer-classification-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma: { $transaction: async (fn, config) => { log('transaction', config); return fn(tx); } } },
    '@/modules/permissions/access-control': { checkPermission: async (args, client) => {
      assert.equal(client, tx); log('permission', args);
      if (Object.prototype.hasOwnProperty.call(grants, args.permission)) return grants[args.permission];
      if (args.permission === 'sales.customer.view') return global;
      if (args.permission === 'sales.customer.classify') return global;
      if (args.permission === 'sales.customer.classification.manage') return global;
      return denied;
    } },
    './customer-directory-policy': directory,
    './customer-profile-policy': profile,
    './customer-classification-policy': policy,
  });
  return { calls, service };
}

const createCatalog = { name: 'مشتری ویژه', description: 'گروه مهم', colorKey: 'blue' };
const updateCatalog = { ...createCatalog, isActive: 'false', updatedAt: '2026-12-01T00:00:00.000Z' };

test('classification parser normalizes tags and rejects unknown, duplicate and oversized input', () => {
  assert.deepEqual(policy.parseCustomerClassificationInput(raw), { revision: 4, customerType: 'COMPANY', categoryId: 'cat2', tagIds: ['tag1', 'tag2'], reason: 'اصلاح گروه مشتری' });
  for (const bad of [
    { ...raw, extra: '1' }, { ...raw, revision: '-1' }, { ...raw, customerType: 'OTHER' },
    { ...raw, categoryId: '../x' }, { ...raw, tagIds: 'not-json' },
    { ...raw, tagIds: JSON.stringify(['tag1', 'tag1']) },
    { ...raw, tagIds: JSON.stringify(Array.from({ length: 21 }, (_, i) => `tag${i}`)) },
    { ...raw, reason: ' ' },
  ]) assert.throws(() => policy.parseCustomerClassificationInput(bad), status(400));
});

test('catalog parser normalizes names, accepts only safe colors and validates optimistic version', () => {
  const parsed = policy.parseCustomerCatalogInput({ ...createCatalog, name: '  گروه   ویژه  ' }, 'create');
  assert.equal(parsed.name, 'گروه ویژه');
  assert.equal(parsed.normalizedName, 'گروه ویژه');
  assert.equal(parsed.isActive, true);
  const update = policy.parseCustomerCatalogInput(updateCatalog, 'update');
  assert.equal(update.isActive, false);
  assert.equal(update.updatedAt.toISOString(), updateCatalog.updatedAt);
  for (const bad of [
    { ...createCatalog, name: ' ' }, { ...createCatalog, colorKey: 'url(javascript:alert(1))' },
    { ...createCatalog, description: 'x'.repeat(501) }, { ...updateCatalog, updatedAt: 'not-a-date' },
    { ...updateCatalog, isActive: 'yes' },
  ]) assert.throws(() => policy.parseCustomerCatalogInput(bad, Object.hasOwn(bad, 'updatedAt') ? 'update' : 'create'), status(400));
});

test('classification options require customer view and gate catalog administration and dormancy separately', async () => {
  const h = setup({ grants: {
    'sales.customer.view': own,
    'sales.customer.classification.manage': denied,
    'sales.sales_order.view': global,
  } });
  const result = await h.service.readCustomerClassificationOptions('u1');
  assert.equal(result.canManageCatalog, false);
  assert.equal(result.canUseDormancy, true);
  assert.deepEqual(result.categories, [category]);
  assert.deepEqual(result.tags, [tag2]);
  const blocked = setup({ grants: { 'sales.customer.view': denied } });
  await assert.rejects(blocked.service.readCustomerClassificationOptions('u1'), status(403));
  assert.ok(!blocked.calls.some(([name]) => ['categories', 'tags'].includes(name)));
});

test('classification read denies inaccessible customer before catalog reads', async () => {
  const h = setup({ grants: { 'sales.customer.view': own }, customerMissing: true });
  await assert.rejects(h.service.readCustomerClassification('u1', 'c1'), status(404));
  assert.ok(!h.calls.some(([name]) => ['categories', 'tags'].includes(name)));
});

test('classification edit scope intersects customer view scope and does not broaden OWN to ALL', async () => {
  const h = setup({ grants: { 'sales.customer.view': own, 'sales.customer.classify': global } });
  const result = await h.service.readCustomerClassification('u1', 'c1');
  assert.equal(result.canEdit, true);
  const reads = h.calls.filter(([name]) => name === 'customerRead');
  assert.deepEqual(reads[0][1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u1' } } });
  assert.deepEqual(reads[1][1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u1' } } });
});

test('classification write denies before customer read when classify and view scopes do not intersect', async () => {
  const h = setup({ grants: { 'sales.customer.view': own, 'sales.customer.classify': assigned } });
  await assert.rejects(h.service.writeCustomerClassification('u1', 'c1', raw), status(403));
  assert.ok(!h.calls.some(([name]) => name === 'customerRead'));
});

test('classification update uses revision CAS, adds and removes tag links, and audits in one transaction', async () => {
  const h = setup();
  const result = await h.service.writeCustomerClassification('manager', 'c1', raw);
  assert.deepEqual(result, { changed: true, revision: 5 });
  assert.equal(h.calls[0][1].isolationLevel, 'Serializable');
  assert.deepEqual(h.calls.find(([name]) => name === 'classificationUpdate')[1], {
    where: { customerId: 'c1', revision: 4 }, data: { customerType: 'COMPANY', categoryId: 'cat2', revision: { increment: 1 } },
  });
  assert.deepEqual(h.calls.find(([name]) => name === 'tagCreateMany')[1].data, [{ customerId: 'c1', tagId: 'tag2' }]);
  assert.equal(h.calls.filter(([name]) => name === 'audit').length, 1);
  assert.equal(h.calls.find(([name]) => name === 'audit')[1].data.action, policy.CUSTOMER_CLASSIFICATION_EVENT);
});

test('classification retains an already assigned inactive tag but rejects adding an inactive tag', async () => {
  const inactive = { id: 'tag-old', name: 'قدیمی', colorKey: 'slate', isActive: false };
  const h = setup({ current: { ...current, tags: [{ tagId: inactive.id, tag: inactive }] }, activeTags: [] });
  const same = { revision: '4', customerType: 'INDIVIDUAL', categoryId: 'cat1', tagIds: JSON.stringify([inactive.id]), reason: 'حفظ برچسب فعلی' };
  assert.deepEqual(await h.service.writeCustomerClassification('manager', 'c1', same), { changed: false, revision: 4 });
  const add = { ...same, tagIds: JSON.stringify([inactive.id, 'tag-new']) };
  await assert.rejects(h.service.writeCustomerClassification('manager', 'c1', add), status(409));
  assert.ok(!h.calls.some(([name]) => ['classificationUpdate', 'tagCreateMany', 'audit'].includes(name)));
});

test('stale classification revision and CAS conflict do not create audit records', async () => {
  const stale = setup();
  await assert.rejects(stale.service.writeCustomerClassification('manager', 'c1', { ...raw, revision: '3' }), status(409));
  assert.ok(!stale.calls.some(([name]) => name === 'audit'));
  const cas = setup({ casFailure: true });
  await assert.rejects(cas.service.writeCustomerClassification('manager', 'c1', raw), status(409));
  assert.ok(!cas.calls.some(([name]) => name === 'audit'));
});

test('new classification creates a separate CRM record and never updates commercial Customer fields', async () => {
  const h = setup({ current: null, activeTags: [tag1] });
  const input = { revision: '0', customerType: 'COMPANY', categoryId: 'cat1', tagIds: JSON.stringify(['tag1']), reason: 'طبقه‌بندی اولیه' };
  const result = await h.service.writeCustomerClassification('manager', 'c1', input);
  assert.deepEqual(result, { changed: true, revision: 1 });
  assert.deepEqual(h.calls.find(([name]) => name === 'classificationCreate')[1].data, { customerId: 'c1', customerType: 'COMPANY', categoryId: 'cat1', revision: 1 });
  assert.ok(!h.calls.some(([name]) => name === 'customerUpdate'));
  assert.equal(h.calls.filter(([name]) => name === 'audit').length, 1);
});

test('catalog management requires global independent permission before catalog reads', async () => {
  const h = setup({ grants: { 'sales.customer.classification.manage': own } });
  await assert.rejects(h.service.readCustomerClassificationCatalog('u1'), status(403));
  assert.ok(!h.calls.some(([name]) => ['categories', 'tags'].includes(name)));
});

test('category create uses normalized unique key and records audit', async () => {
  const h = setup();
  const result = await h.service.saveCustomerCategory('manager', createCatalog);
  assert.deepEqual(result, { id: 'cat-new', changed: true });
  assert.equal(h.calls.find(([name]) => name === 'categoryFind')[1].where.normalizedName, 'مشتری ویژه');
  assert.equal(h.calls.find(([name]) => name === 'categoryCreate')[1].data.name, 'مشتری ویژه');
  assert.equal(h.calls.find(([name]) => name === 'audit')[1].data.action, policy.CUSTOMER_CATEGORY_CREATED);
});

test('duplicate catalog names and stale catalog updates are rejected before audit', async () => {
  const duplicate = setup({ duplicate: true });
  await assert.rejects(duplicate.service.saveCustomerTag('manager', createCatalog), status(409));
  assert.ok(!duplicate.calls.some(([name]) => ['tagCreate', 'audit'].includes(name)));
  const stale = setup({ catalogCurrent: { id: 'cat1', updatedAt: new Date('2026-11-01T00:00:00.000Z') } });
  await assert.rejects(stale.service.saveCustomerCategory('manager', updateCatalog, 'cat1'), status(409));
  assert.ok(!stale.calls.some(([name]) => ['categoryUpdate', 'audit'].includes(name)));
});

test('schema and migration add separate classification records without mutating customer or order history', () => {
  const schema = read('prisma/schema.prisma');
  const migration = read('prisma/migrations/20261203080000_customer_crm_classification/migration.sql');
  assert.match(schema, /enum CustomerType\s*\{\s*UNSPECIFIED\s+INDIVIDUAL\s+COMPANY/s);
  assert.match(schema, /model CustomerCrmClassification\s*\{[\s\S]*?customerType CustomerType @default\(UNSPECIFIED\)/);
  assert.match(schema, /model CustomerCrmCategory\s*\{[\s\S]*?normalizedName String @unique/);
  assert.match(schema, /model CustomerCrmTagAssignment\s*\{[\s\S]*?@@id\(\[customerId, tagId\]\)/);
  assert.match(migration, /ON DELETE CASCADE/);
  assert.match(migration, /sales\.customer\.classify/);
  assert.match(migration, /sales\.customer\.classification\.manage/);
  assert.doesNotMatch(migration, /UPDATE "Customer"|UPDATE "SalesOrder"|DELETE FROM "Customer"|DELETE FROM "SalesOrder"/);
});

test('all CRM-03D TS and TSX files parse without syntax diagnostics', () => {
  const files = [
    'modules/sales/customer-classification-policy.ts',
    'modules/sales/customer-classification-service.ts',
    'modules/sales/customer-directory-policy.ts',
    'modules/sales/customer-directory-service.ts',
    'app/(erp)/sales/customers/page.tsx',
    'app/(erp)/sales/customers/[id]/page.tsx',
    'app/(erp)/sales/customers/[id]/classification/page.tsx',
    'app/(erp)/sales/customers/[id]/classification/classification-form.tsx',
    'app/(erp)/sales/customers/[id]/classification/actions.ts',
    'app/(erp)/sales/customers/classification/catalog/page.tsx',
    'app/(erp)/sales/customers/classification/catalog/catalog-manager.tsx',
    'app/(erp)/sales/customers/classification/catalog/actions.ts',
  ];
  assert.match(read('app/(erp)/sales/customers/[id]/page.tsx'), /\/classification/);
  for (const file of files) {
    const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
    assert.deepEqual(out.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error), [], file);
  }
});
