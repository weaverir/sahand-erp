const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const shell = read('components/layout/erp-shell.tsx');

test('four operational sidebar sections are present', () => {
  for (const section of ['production', 'sales', 'warehouse', 'accounting']) {
    assert.match(shell, new RegExp(`id="erp-${section}-submenu"`));
    assert.match(shell, new RegExp(`items=\\{${section}Navigation\\}`));
  }
});

test('management is reserved and contains no navigation links', () => {
  assert.match(shell, /بخش مدیریت فعلاً بدون زیرمنو است/);
  assert.doesNotMatch(shell, /managementNavigation|href: "\/(reports|quality|settings)"/);
});

test('production links existing modules without exposing unguarded MRP', () => {
  assert.match(shell, /href: "\/items".*permission: "items\.items\.view"/);
  assert.match(shell, /href: "\/production\/mrp"/);
  assert.match(shell, /requiredPermissions: \["items\.items\.view", "production\.work_order\.view", "warehouse\.stock\.view"\]/);
});

test('all new module landing pages guard their routes', () => {
  const specs = {
    production: 'production.work_order.view',
    sales: 'sales.sales_order.view',
    warehouse: 'warehouse.stock.view',
    accounting: 'accounting.payroll.view',
  };
  for (const [section, permission] of Object.entries(specs)) {
    const source = read(`app/(erp)/${section}/page.tsx`);
    assert.ok(source.includes(`requirePagePermission("${permission}")`), `${section} must enforce ${permission}`);
    if (section === 'sales') {
      // 34C replaces the placeholder landing with actual global-permission links.
      assert.match(source, /grant\.allowed && grant\.scopes\.includes\("ALL"\)/);
      assert.match(source, /\{canOpen \? <section/);
      assert.match(source, /href="\/sales\/orders"/);
      assert.match(source, /href="\/sales\/orders\/changes"/);
    } else {
      assert.ok(source.includes(['production','warehouse'].includes(section) ? 'ProductionWorkspace' : 'ErpSectionHome'));
    }
  }
});

test('new routes avoid cacheComponents-incompatible runtime declaration', () => {
  for (const section of ['production', 'sales', 'warehouse', 'accounting']) {
    assert.doesNotMatch(read(`app/(erp)/${section}/page.tsx`), /export const runtime/);
  }
});
