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
    if (!(key in imports)) throw Error('Unexpected import: ' + key);
    return imports[key];
  }, m, m.exports);
  return m.exports;
}

const dir = load('modules/sales/customer-directory-policy.ts');
const p = load('modules/sales/customer-profile-policy.ts', { './customer-directory-policy': dir });
const assignment = load('modules/sales/customer-assignment-policy.ts', {
  './customer-directory-policy': dir,
  './customer-profile-policy': p,
});
const stamp = '2026-11-28T00:00:00.000Z';
const raw = { code: 'C-1', name: ' مشتری ', nationalId: '123', partyKind:'',economicCode:'',registrationNumber:'', phone: '', mobile: '', email: '', address: '', postalCode: '', description: '', paymentTermsDays: '0', isActive: 'true' };
const { code, ...rawFields } = raw;
const patch = { ...rawFields, updatedAt: stamp };
const current = { id: 'c1', code, name: 'مشتری', nationalId: '123',partyKind:null,economicCode:null,registrationNumber:null, phone: null, mobile: null, email: null, address: null, postalCode: null, description: null, paymentTermsDays: 0, isActive: true, createdAt: new Date(stamp), updatedAt: new Date(stamp) };
const globalGrant = { allowed: true, scopes: ['ALL'] };
const status = n => e => e instanceof dir.CustomerDirectoryError && e.statusCode === n;

function setup(opts = {}) {
  const calls = [];
  const mark = (key, args) => calls.push([key, args]);
  const tx = {
    customer: {
      findUnique: async args => { mark('findUnique', args); return opts.missing ? null : current; },
      findFirst: async args => {
        mark('findFirst', args);
        const where = args.where ?? {};
        if (where.code) return opts.duplicateCode ? { id: 'other' } : null;
        if (where.nationalId) return opts.duplicateNational ? { id: 'other' } : null;
        if (where.id && typeof where.id === 'object' && where.id.not) return opts.duplicateNational ? { id: 'other' } : null;
        if (typeof where.id === 'string') return opts.missing || opts.inaccessible ? null : current;
        return null;
      },
      create: async args => { mark('create', args); if (opts.prismaError) throw { code: opts.prismaError }; return { id: 'c2' }; },
      updateMany: async args => { mark('updateMany', args); return { count: opts.conflict ? 0 : 1 }; },
    },
    customerCrmAssignment: {
      create: async args => { mark('assignmentCreate', args); },
    },
    user: {
      findFirst: async args => { mark('actorLookup', args); return { id: 'u', fullName: 'کاربر' }; },
    },
    auditLog: {
      create: async args => { mark('auditCreate', args); },
      findMany: async args => { mark('auditRead', args); return []; },
    },
    salesOrder: {
      findMany: async args => { mark('orders', args); return []; },
      count: async args => { mark('orderCount', args); return 0; },
    },
    quotation: {
      findMany: async args => { mark('quotes', args); return []; },
      count: async args => { mark('quoteCount', args); return 0; },
    },
  };
  const defaults = {
    [dir.CUSTOMER_VIEW]: globalGrant,
    [p.CUSTOMER_CREATE]: globalGrant,
    [p.CUSTOMER_UPDATE]: globalGrant,
    [p.ORDER_VIEW]: globalGrant,
    [p.QUOTATION_VIEW]: globalGrant,
  };
  const service = load('modules/sales/customer-profile-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma: { $transaction: async (fn, options) => { mark('tx', options); return fn(tx); } } },
    '@/modules/permissions/access-control': {
      checkPermission: async (args, client) => {
        assert.equal(client, tx);
        mark('permission', args.permission);
        return opts.grants?.[args.permission] ?? defaults[args.permission] ?? { allowed: false, scopes: [] };
      },
    },
    './customer-directory-policy': dir,
    './customer-assignment-policy': assignment,
    './customer-profile-policy': p,
  });
  return { calls, service };
}

test('valid create trims and maps empty values; update cannot change customer code', () => {
  const v = p.parseCustomerWrite(raw, 'create');
  assert.equal(v.fields.name, 'مشتری');
  assert.equal(v.fields.mobile, null);
  assert.equal(v.fields.paymentTermsDays, 0);
  assert.throws(() => p.parseCustomerWrite({ ...patch, code: 'new' }, 'update'));
  assert.equal(p.parseCustomerWrite(patch, 'update').stamp.toISOString(), stamp);
});

test('malformed fields, date, code, email and status rejected', () => {
  for (const change of [{ name: ' ' }, { code: 'A B' }, { email: 'x' }, { paymentTermsDays: '-1' }, { paymentTermsDays: '36501' }, { isActive: true }, { mobile: [] }, { admin: true }]) {
    assert.throws(() => p.parseCustomerWrite({ ...raw, ...change }, 'create'));
  }
  assert.throws(() => p.parseCustomerWrite({ ...patch, updatedAt: 'today' }, 'update'));
  assert.throws(() => p.validCustomerId('../x'));
});

for (const [label, grants, mode] of [
  ['view denied', { [dir.CUSTOMER_VIEW]: { allowed: false, scopes: ['ALL'] } }, 'create'],
  ['create denied', { [p.CUSTOMER_CREATE]: { allowed: false, scopes: ['ALL'] } }, 'create'],
  ['update denied', { [p.CUSTOMER_UPDATE]: { allowed: false, scopes: [] } }, 'update'],
  ['department scope unsupported', { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['DEPARTMENT'] } }, 'create'],
]) test('write denied before customer read: ' + label, async () => {
  const h = setup({ grants });
  await assert.rejects(h.service.writeCustomer('u', mode === 'update' ? patch : raw, mode === 'update' ? 'c1' : undefined), status(403));
  assert.ok(h.calls.every(c => ['tx', 'permission'].includes(c[0])));
});

test('global create keeps customer unassigned and records creation audit', async () => {
  const h = setup();
  assert.deepEqual(await h.service.writeCustomer('u', raw), { id: 'c2' });
  assert.equal(h.calls[0][1].isolationLevel, 'Serializable');
  assert.equal(h.calls.find(c => c[0] === 'findFirst')[1].where.code.mode, 'insensitive');
  assert.equal(h.calls.filter(c => c[0] === 'findFirst').length, 2);
  assert.equal(h.calls.find(c => c[0] === 'auditCreate')[1].data.actorUserId, 'u');
  assert.equal(h.calls.find(c => c[0] === 'create')[1].data.code, 'C-1');
  assert.ok(!h.calls.some(c => c[0] === 'assignmentCreate'));
});

test('OWN create automatically assigns the new customer to the creator in the same transaction', async () => {
  const own = { allowed: true, scopes: ['OWN'] };
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: own, [p.CUSTOMER_CREATE]: own } });
  assert.deepEqual(await h.service.writeCustomer('u', raw), { id: 'c2' });
  assert.deepEqual(h.calls.find(c => c[0] === 'assignmentCreate')[1].data, { customerId: 'c2', ownerUserId: 'u', revision: 1 });
  const event = h.calls.find(c => c[0] === 'auditCreate' && c[1].data.action === assignment.ASSIGNMENT_EVENT)[1].data;
  assert.equal(event.details.next.owner.id, 'u');
  assert.equal(event.details.reason, 'مالکیت اولیه هنگام ثبت مشتری');
  assert.ok(h.calls.find(c => c[0] === 'auditCreate' && c[1].data.action === 'CUSTOMER_CREATED'));
});

test('OWN view plus ALL create still assigns creator to avoid an inaccessible new customer', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['OWN'] }, [p.CUSTOMER_CREATE]: globalGrant } });
  await h.service.writeCustomer('u', raw);
  assert.equal(h.calls.find(c => c[0] === 'assignmentCreate')[1].data.ownerUserId, 'u');
});

test('ASSIGNED-only scope cannot create a customer', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['ASSIGNED'] }, [p.CUSTOMER_CREATE]: globalGrant } });
  await assert.rejects(h.service.writeCustomer('u', raw), status(403));
  assert.ok(!h.calls.some(c => ['findFirst', 'create', 'assignmentCreate'].includes(c[0])));
});

for (const opt of ['duplicateCode', 'duplicateNational']) test('duplicate blocks insert: ' + opt, async () => {
  const h = setup({ [opt]: true });
  await assert.rejects(h.service.writeCustomer('u', raw), status(409));
  assert.ok(!h.calls.some(c => ['create', 'auditCreate'].includes(c[0])));
});

test('update stale version rejected before mutation', async () => {
  const h = setup();
  await assert.rejects(h.service.writeCustomer('u', { ...patch, updatedAt: '2025-01-01T00:00:00.000Z' }, 'c1'), status(409));
  assert.ok(!h.calls.some(c => c[0] === 'updateMany'));
});

test('OWN scope update is constrained by owner relation and cannot broaden through ALL update grant', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['OWN'] }, [p.CUSTOMER_UPDATE]: globalGrant } });
  await h.service.writeCustomer('u', { ...patch, isActive: 'false', nationalId: '456' }, 'c1');
  const read = h.calls.find(c => c[0] === 'findFirst' && c[1].where.id === 'c1');
  assert.deepEqual(read[1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u' } } });
  const w = h.calls.find(c => c[0] === 'updateMany')[1];
  assert.deepEqual(w.where, { id: 'c1', updatedAt: new Date(stamp), crmAssignment: { is: { ownerUserId: 'u' } } });
  assert.equal(w.data.isActive, false);
  assert.ok(!('code' in w.data));
  assert.equal(h.calls.find(c => c[0] === 'findFirst' && c[1].where.nationalId)[1].where.id.not, 'c1');
  assert.deepEqual(h.calls.find(c => c[0] === 'auditCreate' && c[1].data.action === 'CUSTOMER_UPDATED')[1].data.details.fields, ['nationalId', 'isActive']);
});

test('view OWN and update ASSIGNED have empty intersection and deny before customer lookup', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['OWN'] }, [p.CUSTOMER_UPDATE]: { allowed: true, scopes: ['ASSIGNED'] } } });
  await assert.rejects(h.service.writeCustomer('u', patch, 'c1'), status(403));
  assert.ok(!h.calls.some(c => c[0] === 'findFirst'));
});

test('duplicate national ID and concurrent update rejected without audit', async () => {
  for (const opt of ['duplicateNational', 'conflict']) {
    const h = setup({ [opt]: true });
    await assert.rejects(h.service.writeCustomer('u', { ...patch, nationalId: '456' }, 'c1'), status(409));
    assert.ok(!h.calls.some(c => c[0] === 'auditCreate' && c[1].data.action === 'CUSTOMER_UPDATED'));
  }
});

test('unchanged update performs no mutation or duplicate lookup', async () => {
  const h = setup();
  await h.service.writeCustomer('u', patch, 'c1');
  assert.ok(!h.calls.some(c => ['updateMany', 'auditCreate'].includes(c[0])));
});

for (const prismaError of ['P2002', 'P2034']) test('Prisma conflict safe message ' + prismaError, async () => {
  const h = setup({ prismaError });
  await assert.rejects(h.service.writeCustomer('u', raw), status(409));
});

test('profile denied before customer lookup when grant has no supported CRM scope', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['DEPARTMENT'] } } });
  await assert.rejects(h.service.readCustomerProfile('u', 'c1'), status(403));
  assert.ok(!h.calls.some(c => c[0] === 'findFirst'));
});

test('profile returns 404 for an inaccessible OWN customer before history queries', async () => {
  const h = setup({ inaccessible: true, grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['OWN'] } } });
  await assert.rejects(h.service.readCustomerProfile('u', 'c1'), status(404));
  assert.deepEqual(h.calls.find(c => c[0] === 'findFirst')[1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u' } } });
  assert.ok(!h.calls.some(c => ['orders', 'quotes', 'auditRead'].includes(c[0])));
});

test('OWN profile is visible and edit permission is intersected with the view scope', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['OWN'] }, [p.CUSTOMER_UPDATE]: globalGrant } });
  const result = await h.service.readCustomerProfile('u', 'c1');
  assert.equal(result.canEdit, true);
  const customerRead = h.calls.find(c => c[0] === 'findFirst' && c[1].where.id === 'c1');
  assert.deepEqual(customerRead[1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u' } } });
  const editRead = h.calls.filter(c => c[0] === 'findFirst' && c[1].select?.id === true).at(-1);
  assert.deepEqual(editRead[1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u' } } });
});

test('shared profile is visible but OWN-only update does not permit editing it', async () => {
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['ASSIGNED'] }, [p.CUSTOMER_UPDATE]: { allowed: true, scopes: ['OWN'] } } });
  const result = await h.service.readCustomerProfile('u', 'c1');
  assert.equal(result.canEdit, false);
  assert.deepEqual(h.calls.find(c => c[0] === 'findFirst' && c[1].where.id === 'c1')[1].where, { id: 'c1', crmAssignment: { is: { shares: { some: { userId: 'u' } } } } });
});

test('order and quotation histories remain independently gated by their existing global permissions', async () => {
  const h = setup({ grants: {
    [p.ORDER_VIEW]: { allowed: true, scopes: ['OWN'] },
    [p.CUSTOMER_UPDATE]: { allowed: false, scopes: [] },
  } });
  const result = await h.service.readCustomerProfile('u', 'c1');
  assert.equal(result.canEdit, false);
  assert.equal(result.orders, null);
  assert.equal(result.orderCount, null);
  assert.equal(result.quoteCount, 0);
  assert.ok(!h.calls.some(c => ['orders', 'orderCount'].includes(c[0])));
  assert.deepEqual(h.calls.find(c => c[0] === 'quotes')[1].where, { customerId: 'c1' });
  assert.equal(h.calls.find(c => c[0] === 'quotes')[1].take, 20);
  assert.deepEqual(h.calls.find(c => c[0] === 'auditRead')[1].select, { id: true, action: true, createdAt: true });
});

test('global profile histories remain bounded and scoped to the selected customer', async () => {
  const h = setup();
  const r = await h.service.readCustomerProfile('u', 'c1');
  assert.equal(r.canEdit, true);
  assert.deepEqual(h.calls.find(c => c[0] === 'orders')[1].where, { customerId: 'c1' });
  assert.equal(h.calls.find(c => c[0] === 'orders')[1].take, 20);
  assert.deepEqual(h.calls.find(c => c[0] === 'orderCount')[1].where, { customerId: 'c1' });
});

test('create permission is available only when view and create scopes overlap in ALL or OWN', async () => {
  const own = { allowed: true, scopes: ['OWN'] };
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: own, [p.CUSTOMER_CREATE]: own } });
  assert.equal(await h.service.customerCreateAllowed('u'), true);
  const sharedOnly = setup({ grants: { [dir.CUSTOMER_VIEW]: { allowed: true, scopes: ['ASSIGNED'] }, [p.CUSTOMER_CREATE]: globalGrant } });
  assert.equal(await sharedOnly.service.customerCreateAllowed('u'), false);
});

test('editor checks write permission and customer scope before returning a record', async () => {
  const own = { allowed: true, scopes: ['OWN'] };
  const h = setup({ grants: { [dir.CUSTOMER_VIEW]: own, [p.CUSTOMER_CREATE]: own, [p.CUSTOMER_UPDATE]: { allowed: false, scopes: [] } } });
  assert.equal(await h.service.requireCustomerEditor('u'), null);
  await assert.rejects(h.service.requireCustomerEditor('u', 'c1'), status(403));
  const scoped = setup({ grants: { [dir.CUSTOMER_VIEW]: own, [p.CUSTOMER_UPDATE]: globalGrant } });
  await scoped.service.requireCustomerEditor('u', 'c1');
  assert.deepEqual(scoped.calls.find(c => c[0] === 'findFirst')[1].where, { id: 'c1', crmAssignment: { is: { ownerUserId: 'u' } } });
});

test('customer pages and actions use server-side scope-aware service gates', () => {
  const files = [
    'app/(erp)/sales/customers/actions.ts',
    'app/(erp)/sales/customers/new/page.tsx',
    'app/(erp)/sales/customers/[id]/page.tsx',
    'app/(erp)/sales/customers/[id]/edit/page.tsx',
    'app/(erp)/sales/customers/page.tsx',
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }, fileName: file, reportDiagnostics: true });
    assert.deepEqual(out.diagnostics.filter(x => x.category === ts.DiagnosticCategory.Error), []);
  }
  const profile = fs.readFileSync(path.join(root, 'app/(erp)/sales/customers/[id]/page.tsx'), 'utf8');
  assert.match(profile, /readCustomerProfile\(user\.id, id\)/);
  const actions = fs.readFileSync(path.join(root, 'app/(erp)/sales/customers/actions.ts'), 'utf8');
  assert.match(actions, /writeCustomer\(user\.id, raw, id \?\? undefined\)/);
});

test('customer legal fields normalize Persian digits and distinguish individuals and companies',()=>{
 const company=p.parseCustomerWrite({...raw,partyKind:'COMPANY',nationalId:'۱۲۳۴۵۶۷۸۹۰۱',economicCode:'۱۲۳۴',registrationNumber:'۵۶'},'create').fields;assert.equal(company.nationalId,'12345678901');assert.equal(company.economicCode,'1234');assert.equal(company.registrationNumber,'56');
 assert.throws(()=>p.parseCustomerWrite({...raw,partyKind:'INDIVIDUAL',nationalId:'1234567890',registrationNumber:'12'},'create'));assert.throws(()=>p.parseCustomerWrite({...raw,partyKind:'COMPANY',nationalId:'123'},'create'));
});
