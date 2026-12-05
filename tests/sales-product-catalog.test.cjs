const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
function load(file, imports = {}) {
  const source = read(file);
  const out = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX }, reportDiagnostics: true, fileName: file });
  assert.deepEqual((out.diagnostics || []).filter((x) => x.category === ts.DiagnosticCategory.Error), [], file);
  const loadedModule = { exports: {} };
  new Function('require', 'module', 'exports', out.outputText)((key) => {
    if (!(key in imports)) throw new Error('Unexpected import: ' + key);
    return imports[key];
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
const policy = load('modules/sales/product-catalog-policy.ts');
const stockAvailabilityPolicy = load('modules/warehouse/stock-availability-policy.ts');

test('catalog query defaults, trims search and bounds page', async () => {
  const p = policy;
  assert.deepEqual(p.parseSalesProductCatalogQuery(undefined), { q: '', page: 1 });
  assert.deepEqual(p.parseSalesProductCatalogQuery({ q: '  Type-C  ', page: '3' }), { q: 'Type-C', page: 3 });
  assert.equal(p.salesProductCatalogHref({ q: 'A&B', page: 2 }, 3), '/sales/catalog?q=A%26B&page=3');
  assert.equal(p.salesProductCatalogHref({ q: '', page: 1 }, 1), '/sales/catalog');
});

test('catalog query rejects repeated, malformed and unknown parameters', async () => {
  const p = policy;
  for (const input of [
    { q: ['one', 'two'] },
    { q: 'x'.repeat(101) },
    { q: 'bad\nquery' },
    { page: '0' },
    { page: '1.5' },
    { page: '10001' },
    { page: ['1', '2'] },
    { unexpected: 'x' },
  ]) {
    assert.throws(() => p.parseSalesProductCatalogQuery(input), p.SalesProductCatalogError);
  }
});

test('product readiness requires exactly one effective approved BOM and routing', async () => {
  const p = policy;
  const validBom = { versionCount: 1, lineCount: 3, hasOptionalLines: false };
  const validRouting = { versionCount: 1, stepCount: 4 };
  const goodBom = p.resolveBomReadiness(validBom);
  const goodRouting = p.resolveRoutingReadiness(validRouting);
  assert.equal(goodBom, 'READY');
  assert.equal(goodRouting, 'READY');
  assert.equal(p.resolveProductReadiness(goodBom, goodRouting), 'READY');
  const missingBom = p.resolveBomReadiness({ versionCount: 0, lineCount: 0, hasOptionalLines: false });
  const ambiguousBom = p.resolveBomReadiness({ versionCount: 2, lineCount: 3, hasOptionalLines: false });
  const invalidBom = p.resolveBomReadiness({ versionCount: 1, lineCount: 0, hasOptionalLines: false });
  assert.equal(missingBom, 'MISSING');
  assert.equal(ambiguousBom, 'AMBIGUOUS');
  assert.equal(invalidBom, 'INVALID');
  assert.equal(p.resolveBomReadiness({ ...validBom, hasOptionalLines: true }), 'INVALID');
  const missingRouting = p.resolveRoutingReadiness({ versionCount: 0, stepCount: 0 });
  const ambiguousRouting = p.resolveRoutingReadiness({ versionCount: 2, stepCount: 4 });
  const invalidRouting = p.resolveRoutingReadiness({ versionCount: 1, stepCount: 0 });
  assert.equal(missingRouting, 'MISSING');
  assert.equal(ambiguousRouting, 'AMBIGUOUS');
  assert.equal(invalidRouting, 'INVALID');
  assert.equal(p.resolveProductReadiness(missingBom, ambiguousRouting), 'INCOMPLETE');
});

test('catalog data access is read-only, gates catalog and inventory separately, and reuses the warehouse projection', () => {
  const service = read('modules/sales/product-catalog-service.ts');
  const permissions = [
    'sales.sales_order.view',
    'items.items.view',
    'production.work_order.view',
    'warehouse.stock.view',
  ];
  for (const permission of permissions) assert.ok(service.includes(permission), `missing ${permission}`);
  assert.ok(service.indexOf('requireGlobalGrant(salesGrant') < service.indexOf('tx.item.count'));
  assert.ok(service.indexOf('requireGlobalGrant(itemGrant') < service.indexOf('tx.item.count'));
  assert.ok(service.indexOf('requireGlobalGrant(productionGrant') < service.indexOf('tx.item.count'));
  assert.ok(service.indexOf('warehouse.stock.view') < service.indexOf('tx.stockBalance.findMany'));
  assert.match(service, /inventoryAccess\s*=\s*warehouseGrant\.allowed\s*&&\s*warehouseGrant\.scopes\.includes\("ALL"\)/);
  assert.match(service, /projectStockAvailability\(/);
  assert.match(service, /tx\.stockBalance\.findMany/);
  assert.match(service, /tx\.stockReservation\.findMany/);
  assert.match(service, /isActive:\s*true/);
  assert.match(service, /itemType:\s*"FINISHED_GOOD"/);
  assert.match(service, /status:\s*"APPROVED"/);
  assert.match(service, /effectiveFrom/);
  assert.match(service, /effectiveUntil/);
  assert.match(service, /isolationLevel:\s*"RepeatableRead"/);
  assert.doesNotMatch(service, /\.(?:create|createMany|update|updateMany|delete|deleteMany|upsert)\s*\(/);
  assert.doesNotMatch(service, /tx\.stockMovement/);
});

test('catalog page and navigation keep the server-side permission boundary', () => {
  const page = read('app/(erp)/sales/catalog/page.tsx');
  const nav = read('components/layout/erp-shell.tsx');
  const home = read('app/(erp)/sales/page.tsx');
  assert.match(page, /requirePagePermission\("sales\.sales_order\.view"\)/);
  assert.match(page, /readSalesProductCatalog\(user\.id/);
  assert.match(page, /redirect\("\/forbidden"\)/);
  assert.match(nav, /href:\s*"\/sales\/catalog"/);
  for (const permission of ['sales.sales_order.view', 'items.items.view', 'production.work_order.view']) {
    assert.ok(nav.includes(permission), `navigation missing ${permission}`);
  }
  assert.match(home, /href="\/sales\/catalog"/);
});

function globalGrant() { return { allowed: true, scopes: ['ALL'], isSystemAdmin: false }; }
function makeService({ grants = {}, rows = [], total = rows.length, balances = [], reservations = [] } = {}) {
  const calls = [];
  const tx = {
    item: {
      count: async (args) => { calls.push(['count', args]); return total; },
      findMany: async (args) => { calls.push(['findMany', args]); return rows; },
    },
    stockBalance: {
      findMany: async (args) => { calls.push(['stockBalance.findMany', args]); return balances; },
    },
    stockReservation: {
      findMany: async (args) => { calls.push(['stockReservation.findMany', args]); return reservations; },
    },
  };
  const prisma = {
    $transaction: async (work, options) => {
      calls.push(['transaction', options]);
      return work(tx);
    },
  };
  const service = load('modules/sales/product-catalog-service.ts', {
    'server-only': {},
    '@/libs/prisma': { prisma },
    '@/modules/permissions/access-control': {
      checkPermission: async (args, client) => {
        assert.equal(client, tx);
        calls.push(['permission', args.permission]);
        return grants[args.permission] ?? globalGrant();
      },
    },
    './product-catalog-policy': policy,
    '@/modules/warehouse/stock-availability-policy': stockAvailabilityPolicy,
  });
  return { calls, service };
}

function sampleProduct({ bomVersions, routingVersions } = {}) {
  const decimal = (value) => ({ toString: () => value });
  return {
    id: 'item-fg-1', sku: 'FG-001', name: 'محصول نهایی نمونه', description: 'شرح محصول', baseUnit: 'PIECE',
    productProfile: {
      connectorFrom: 'USB-C', connectorTo: 'USB-A', cableLengthMm: 1000,
      conductorMaterial: 'Copper', jacketMaterial: 'PVC', ratedPowerW: decimal('18.50'), ratedCurrentA: decimal('3.00'),
      supportsData: true, hasChip: false, chipModel: null, technicalNotes: 'مشخصات فنی',
      bomVersions: bomVersions ?? [{ id: 'bom-v2', versionNumber: 2, lines: [{
        id: 'bom-line-1', quantity: decimal('1.0000'), wastePercentage: decimal('2.5000'), isOptional: false,
        componentItem: { sku: 'CON-001', name: 'کانکتور Type-C', baseUnit: 'PIECE' },
      }] }],
      routingVersions: routingVersions ?? [{ id: 'route-v1', versionNumber: 1, steps: [{
        id: 'route-step-1', sequence: 1, operationCode: 'ASSY', operationName: 'مونتاژ', workCenterCode: 'LINE-1', requiresQC: true,
      }] }],
    },
  };
}

test('denied global permission stops before catalog count and product reads', async () => {
  const h = makeService({ grants: { 'items.items.view': { allowed: true, scopes: ['OWN'] } } });
  await assert.rejects(
    h.service.readSalesProductCatalog('sales-user', { q: '', page: 1 }),
    (error) => error.statusCode === 403,
  );
  assert.ok(h.calls.some((call) => call[0] === 'permission' && call[1] === 'items.items.view'));
  assert.ok(!h.calls.some((call) => call[0] === 'count' || call[0] === 'findMany'));
});

test('read uses active finished goods, current approved BOM and approved routing; Decimal values serialize', async () => {
  const h = makeService({ rows: [sampleProduct()], total: 1 });
  const result = await h.service.readSalesProductCatalog('sales-user', { q: 'FG', page: 99 });
  const query = h.calls.find((call) => call[0] === 'findMany')[1];
  assert.equal(query.where.isActive, true);
  assert.equal(query.where.itemType, 'FINISHED_GOOD');
  assert.equal(query.where.OR[0].sku.contains, 'FG');
  assert.equal(query.take, 24);
  assert.equal(query.skip, 0);
  const nested = query.select.productProfile.select;
  assert.equal(nested.bomVersions.where.status, 'APPROVED');
  assert.equal(nested.bomVersions.take, 2);
  assert.equal(nested.routingVersions.where.status, 'APPROVED');
  assert.equal(nested.routingVersions.take, 2);
  assert.equal(result.pagination.page, 1);
  assert.equal(result.products[0].readiness, 'READY');
  assert.equal(result.products[0].bomReadiness, 'READY');
  assert.equal(result.products[0].routingReadiness, 'READY');
  assert.equal(result.products[0].profile.ratedPowerW, '18.50');
  assert.equal(result.products[0].bom.lines[0].quantityPerFinishedUnit, '1.0000');
  assert.equal(result.products[0].bom.lines[0].wastePercentage, '2.5000');
  assert.equal(result.products[0].routing.steps[0].operationName, 'مونتاژ');
  assert.equal(result.inventoryAccess, true);
  assert.equal(result.products[0].inventory.physical, '0');
  assert.equal(result.products[0].inventory.reserved, '0');
  assert.equal(result.products[0].inventory.freeVerified, '0');
  assert.equal(h.calls[0][1].isolationLevel, 'RepeatableRead');
});

test('sales inventory uses approved ledger balances and active reservations for only the visible finished goods', async () => {
  const decimal = (value) => ({ toString: () => value });
  const h = makeService({
    rows: [sampleProduct()],
    balances: [
      {
        itemId: 'item-fg-1', quantity: decimal('150'), status: 'AVAILABLE', batchId: 'batch-good',
        batch: { itemId: 'item-fg-1', qualityStatus: 'APPROVED' },
        location: { isActive: true, warehouse: { isActive: true } }, measurements: [],
      },
      {
        itemId: 'item-fg-1', quantity: decimal('10'), status: 'BLOCKED', batchId: 'batch-blocked',
        batch: { itemId: 'item-fg-1', qualityStatus: 'APPROVED' },
        location: { isActive: true, warehouse: { isActive: true } }, measurements: [],
      },
    ],
    reservations: [
      { itemId: 'item-fg-1', quantity: decimal('30'), batchId: 'batch-good', batch: { itemId: 'item-fg-1' } },
    ],
  });

  const result = await h.service.readSalesProductCatalog('sales-user', { q: '', page: 1 });
  const stock = result.products[0].inventory;
  assert.equal(result.inventoryAccess, true);
  assert.equal(stock.physical, '160');
  assert.equal(stock.verified, '150');
  assert.equal(stock.restricted, '10');
  assert.equal(stock.reserved, '30');
  assert.equal(stock.freeVerified, '120');
  assert.equal(stock.uncoveredReservation, '0');

  const balanceQuery = h.calls.find((call) => call[0] === 'stockBalance.findMany')[1];
  const reservationQuery = h.calls.find((call) => call[0] === 'stockReservation.findMany')[1];
  assert.deepEqual(balanceQuery.where.itemId.in, ['item-fg-1']);
  assert.deepEqual(reservationQuery.where.itemId.in, ['item-fg-1']);
  assert.equal(reservationQuery.where.isActive, true);
  assert.equal(h.calls.some((call) => call[0] === 'stockMovement.findMany'), false);
});

test('missing or non-global warehouse grant hides inventory without blocking catalog or reading stock', async () => {
  const h = makeService({
    grants: { 'warehouse.stock.view': { allowed: true, scopes: ['OWN'] } },
    rows: [sampleProduct()],
  });
  const result = await h.service.readSalesProductCatalog('sales-user', { q: '', page: 1 });
  assert.equal(result.products.length, 1);
  assert.equal(result.inventoryAccess, false);
  assert.equal(result.products[0].inventory, null);
  assert.equal(h.calls.some((call) => call[0] === 'stockBalance.findMany'), false);
  assert.equal(h.calls.some((call) => call[0] === 'stockReservation.findMany'), false);
});

test('ambiguous effective BOM and routing are shown independently, never silently selected', async () => {
  const row = sampleProduct({
    bomVersions: [
      { id: 'bom-v2', versionNumber: 2, lines: [{ id: 'line-1', quantity: { toString: () => '1' }, wastePercentage: { toString: () => '0' }, isOptional: false, componentItem: { sku: 'C1', name: 'قطعه ۱', baseUnit: 'PIECE' } }] },
      { id: 'bom-v3', versionNumber: 3, lines: [{ id: 'line-2', quantity: { toString: () => '2' }, wastePercentage: { toString: () => '0' }, isOptional: false, componentItem: { sku: 'C2', name: 'قطعه ۲', baseUnit: 'PIECE' } }] },
    ],
    routingVersions: [
      { id: 'route-v1', versionNumber: 1, steps: [{ id: 'step-1', sequence: 1, operationCode: 'A', operationName: 'عملیات A', workCenterCode: null, requiresQC: false }] },
      { id: 'route-v2', versionNumber: 2, steps: [{ id: 'step-2', sequence: 1, operationCode: 'B', operationName: 'عملیات B', workCenterCode: null, requiresQC: false }] },
    ],
  });
  const h = makeService({ rows: [row] });
  const result = await h.service.readSalesProductCatalog('sales-user', { q: '', page: 1 });
  assert.equal(result.products[0].readiness, 'INCOMPLETE');
  assert.equal(result.products[0].bomReadiness, 'AMBIGUOUS');
  assert.equal(result.products[0].routingReadiness, 'AMBIGUOUS');
  assert.equal(result.products[0].bom, null);
  assert.equal(result.products[0].routing, null);
});

test('sales catalog inventory workspace and server page transpile without TSX diagnostics', () => {
  for (const file of [
    'modules/sales/product-catalog-service.ts',
    'app/(erp)/sales/catalog/page.tsx',
    'components/sales/product-catalog-workspace.tsx',
  ]) {
    const out = ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
      },
      reportDiagnostics: true,
      fileName: file,
    });
    assert.deepEqual(
      (out.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error),
      [],
      file,
    );
  }
});

test('sales catalog exposes approved BOM and route as read-only and preserves the 100-piece production kit explanation', () => {
  const component = read('components/sales/product-catalog-workspace.tsx');
  assert.match(component, /مشاهده مواد و مقادیر BOM مصوب/);
  assert.match(component, /مشاهده مراحل مسیر تولید مصوب/);
  assert.match(component, /بچ‌های ۱۰۰تایی/);
  assert.match(component, /مقدار پایه \/ یک محصول/);
  assert.match(component, /فقط خواندنی/);
  assert.match(component, /وضعیت موجودی انبار/);
  assert.match(component, /کل موجودی ثبت‌شده/);
  assert.match(component, /رزروهای فعال/);
  assert.match(component, /آزاد قابل تخصیص/);
  assert.match(component, /موجودی نیازمند تأیید یا اندازه‌گیری/);
  assert.doesNotMatch(component, /fetch\(|\bPOST\b|\bPATCH\b|\bDELETE\b/);
});
