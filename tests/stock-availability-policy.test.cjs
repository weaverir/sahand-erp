const test = require('node:test');
const assert = require('node:assert/strict');
const {parseStockDecimal, formatStockDecimal, projectStockAvailability} = require('../modules/warehouse/stock-availability-policy.ts');
const item = (baseUnit='PIECE') => ({itemId:'item-1',sku:'ITEM-1',name:'Part',itemType:'COMPONENT',baseUnit,balances:[],reservations:[]});
const balance = (quantity, {status='AVAILABLE', quality='APPROVED', batchId='batch-1', locationActive=true, warehouseActive=true}={}) => ({quantity,status,batchId,batch:batchId?{itemId:'item-1',qualityStatus:quality}:null,locationActive,warehouseActive});
const reservation = (quantity, batchId=null) => ({quantity,batchId,batch:batchId?{itemId:'item-1'}:null});

test('Decimal(18,4) is handled exactly without floating-point drift',()=>{
  assert.equal(formatStockDecimal(parseStockDecimal('0.1')+parseStockDecimal('0.2')),'0.3');
  assert.equal(formatStockDecimal(parseStockDecimal('1000.0000')),'1000');
  assert.equal(formatStockDecimal(parseStockDecimal('0.0001')),'0.0001');
});
test('rejects negative, overprecision, exponential and oversized quantities',()=>{
  for (const value of ['-1','1.00001','1e4','NaN','100000000000000',' 2','+1'])
    assert.throws(()=>parseStockDecimal(value));
});
test('approved counted stock is netted against active reservations',()=>{
  const i=item();i.balances.push(balance('100'));i.reservations.push(reservation('30'));
  const r=projectStockAvailability(i);
  assert.equal(r.physical,'100');assert.equal(r.verified,'100');assert.equal(r.reserved,'30');assert.equal(r.freeVerified,'70');
});
test('even approved meter stock is uncertain without verified measurement',()=>{
  const i=item('METER');i.balances.push(balance('4875'));
  const r=projectStockAvailability(i);
  assert.equal(r.physical,'4875');assert.equal(r.uncertain,'4875');assert.equal(r.verified,'0');assert.equal(r.freeVerified,'0');
});
test('unbatched stock is uncertain even for pieces',()=>{
  const i=item();i.balances.push(balance('60',{batchId:null}));
  assert.equal(projectStockAvailability(i).uncertain,'60');
});
test('quarantine, blocked, rejected and pending stock are all restricted',()=>{
  const i=item();i.balances.push(balance('2',{status:'QUARANTINE'}),balance('3',{status:'BLOCKED'}),balance('4',{quality:'PENDING'}),balance('5',{quality:'REJECTED'}));
  const r=projectStockAvailability(i);assert.equal(r.restricted,'14');assert.equal(r.verified,'0');
});
test('inactive location or warehouse is not available',()=>{
  const i=item();i.balances.push(balance('11',{locationActive:false}),balance('9',{warehouseActive:false}));
  assert.equal(projectStockAvailability(i).restricted,'20');
});
test('reservations exceeding verified balance are shown as an uncovered commitment',()=>{
  const i=item();i.balances.push(balance('10'));i.reservations.push(reservation('17'));
  const r=projectStockAvailability(i);assert.equal(r.freeVerified,'0');assert.equal(r.uncoveredReservation,'7');
});
test('reservation is subtracted even when it refers to an unavailable batch',()=>{
  const i=item();i.balances.push(balance('10'),balance('20',{status:'BLOCKED'}));i.reservations.push(reservation('6'));
  const r=projectStockAvailability(i);assert.equal(r.freeVerified,'4');assert.equal(r.restricted,'20');
});
test('refuses a balance or reservation pointing to a different item',()=>{
  const i=item();i.balances.push({...balance('10'),batch:{itemId:'other',qualityStatus:'APPROVED'}});
  assert.throws(()=>projectStockAvailability(i),/another item/);
  const j=item();j.reservations.push({...reservation('5','batch-x'),batch:{itemId:'other'}});
  assert.throws(()=>projectStockAvailability(j),/another item/);
});
test('refuses missing or inconsistent batch link',()=>{
  const i=item();i.balances.push({...balance('2'),batch:null});assert.throws(()=>projectStockAvailability(i),/inconsistent/);
  const j=item();j.reservations.push({quantity:'1',batchId:null,batch:{itemId:'item-1'}});
  assert.throws(()=>projectStockAvailability(j),/inconsistent/);
});
test('does not mutate source input',()=>{
  const i=item();i.balances.push(balance('22'));
  const before=JSON.stringify(i);projectStockAvailability(i);assert.equal(JSON.stringify(i),before);
});

test('signed meter measurements split verified quantity from uncertain ledger overhang',()=>{
  const i=item('METER');i.balances.push({...balance('100'),measurement:{status:'APPROVED',verifiedRemaining:'92.75',unverifiedBookQuantity:'7.25'}});
  i.reservations.push(reservation('5'));const r=projectStockAvailability(i);
  assert.equal(r.verified,'92.75');assert.equal(r.uncertain,'7.25');assert.equal(r.freeVerified,'87.75');
});
test('stale measurement mismatching current ledger is never counted as verified',()=>{
  const i=item('KILOGRAM');i.balances.push({...balance('100'),measurement:{status:'APPROVED',verifiedRemaining:'70',unverifiedBookQuantity:'10'}});
  assert.equal(projectStockAvailability(i).verified,'0');assert.equal(projectStockAvailability(i).uncertain,'100');
});
