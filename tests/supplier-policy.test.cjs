const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSupplierWrite, parseSupplierFilters } = require('../modules/warehouse/supplier-policy.ts');

test('creates canonical supplier with optional contact information', () => {
  const parsed = parseSupplierWrite({ code: ' sup-001 ', name: ' صنایع سهند ', phone: '021-1234', email: '' }, 'create');
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.value, { code: 'SUP-001', name: 'صنایع سهند', phone: '021-1234', email: null });
});
test('rejects missing code or name, unsafe codes, unknown and unsupported keys', () => {
  for (const value of [ {}, { name: 'A' }, { code: 'X' }, { code: '../x', name: 'a' },
    { code: 'a', name: 'a', id: 'hack' }, { code: 'a', name: 'a', isActive: false },
    { code: 'a', name: '   ' }, { code: '', name: 'a' }, [] ]) {
    assert.equal(parseSupplierWrite(value, 'create').ok, false, JSON.stringify(value));
  }
});
test('rejects invalid contact formats and excessive field sizes', () => {
  for (const value of [
    { code: 'SUP-1', name: 'A', email: 'bad email' },
    { code: 'SUP-1', name: 'A', nationalId: 'foobar' },
    { code: 'SUP-1', name: 'A', phone: '1'.repeat(41) },
    { code: 'SUP-1', name: 'A', address: 'x'.repeat(501) },
    { code: 'SUP-1', name: 'A', email: 42 },
  ]) assert.equal(parseSupplierWrite(value, 'create').ok, false);
});
test('allows narrow status changes but not unknown patch data', () => {
  assert.deepEqual(parseSupplierWrite({ isActive: false }, 'update'), { ok: true, value: { isActive: false } });
  assert.equal(parseSupplierWrite({ isActive: 'false' }, 'update').ok, false);
  assert.equal(parseSupplierWrite({ updatedAt: '2026-01-01' }, 'update').ok, false);
  assert.equal(parseSupplierWrite({}, 'update').ok, false);
});
test('strict bounded and deduplicated GET filters', () => {
  assert.deepEqual(parseSupplierFilters(new URLSearchParams()), { ok: true, value: { page: 1, search: '', status: 'all' } });
  assert.deepEqual(parseSupplierFilters(new URLSearchParams('page=2&search=Type-C&status=active')), { ok: true, value: { page: 2, search: 'Type-C', status: 'active' } });
  for (const query of ['page=0','page=1.5','page=-1','page=100001','page=01','page=1&page=2','secret=x','search='+'x'.repeat(81),'status=pending']) {
    assert.equal(parseSupplierFilters(new URLSearchParams(query)).ok, false, query);
  }
});
