const test=require('node:test'); const assert=require('node:assert/strict');
const {parseWarehouseQuery}=require('../modules/warehouse/warehouse-query-policy.ts');
const p=(s)=>new URLSearchParams(s);
test('applies bounded default page and limit',()=>assert.deepEqual(parseWarehouseQuery(p('')),{page:1,limit:20,search:undefined,itemType:undefined,warehouseId:undefined}));
test('accepts strict known filters',()=>assert.deepEqual(parseWarehouseQuery(p('page=2&limit=40&search=usb&itemType=COMPONENT&warehouseId=clabc_123')),{page:2,limit:40,search:'usb',itemType:'COMPONENT',warehouseId:'clabc_123'}));
test('rejects unknown or duplicate parameters',()=>{assert.throws(()=>parseWarehouseQuery(p('foo=1')));assert.throws(()=>parseWarehouseQuery(p('limit=5&limit=10')));});
test('rejects invalid item type and unsafe warehouse id',()=>{assert.throws(()=>parseWarehouseQuery(p('itemType=OTHER')));assert.throws(()=>parseWarehouseQuery(p('warehouseId=abcd%2Fef')));});
test('rejects invalid page and excessive page limit',()=>{for(const x of ['page=0','page=-1','page=1.5','page=999999999','limit=101','limit=1e2'])assert.throws(()=>parseWarehouseQuery(p(x)),x);});
test('rejects overlong search',()=>assert.throws(()=>parseWarehouseQuery(p(`search=${'a'.repeat(101)}`))));
