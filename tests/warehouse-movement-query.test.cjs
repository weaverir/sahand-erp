const test = require('node:test');
const assert = require('node:assert/strict');
const {parseWarehouseMovementQuery} = require('../modules/warehouse/warehouse-movement-query.ts');
const query = text => new URLSearchParams(text);
test('default safe paging is bounded', () => {
  assert.deepEqual(parseWarehouseMovementQuery(query('')),
    {page:1, limit:20, search:undefined, warehouseId:undefined, movementType:undefined, status:undefined});
});
test('known and trimmed filters parse correctly', () => {
  assert.deepEqual(parseWarehouseMovementQuery(query('page=2&limit=40&search=+usb+&warehouseId=abc_123&movementType=TRANSFER&status=POSTED')),
    {page:2, limit:40, search:'usb', warehouseId:'abc_123', movementType:'TRANSFER', status:'POSTED'});
});
test('bad statuses, movement types and arbitrary parameters are blocked', () => {
  for(const text of ['status=DELETED', 'movementType=MADE_UP','foo=x','page=1&page=2']) {
    assert.throws(() => parseWarehouseMovementQuery(query(text)), text);
  }
});
test('large pages and unsafe warehouse identifiers are blocked', () => {
  for(const text of ['limit=101','limit=1e2','page=-1','page=100001','page=0','warehouseId=x%2Fy',`search=${'x'.repeat(101)}`]) {
    assert.throws(() => parseWarehouseMovementQuery(query(text)), text);
  }
});
test('all supported movement and document statuses can be parsed', () => {
  for(const type of ['RECEIPT','ISSUE','TRANSFER','ADJUSTMENT','PRODUCTION_CONSUMPTION','PRODUCTION_OUTPUT','SALES_SHIPMENT','RETURN','REVERSAL']) {
    assert.equal(parseWarehouseMovementQuery(query(`movementType=${type}`)).movementType,type);
  }
  for(const status of ['DRAFT','POSTED','CANCELLED']) {
    assert.equal(parseWarehouseMovementQuery(query(`status=${status}`)).status,status);
  }
});
