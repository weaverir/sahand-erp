const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMrpSnapshot } = require('../modules/mrp/mrp-db-snapshot.ts');
const { previewMrp } = require('../modules/mrp/mrp-preview.ts');

const D = (v) => ({toString: () => String(v)});
const item = (id, type, unit, isActive=true) => ({id, sku:id, name:id, itemType:type, baseUnit:unit, isActive});
const batch = (itemId, status='APPROVED') => ({itemId, qualityStatus:status});
const balance = (itemId, quantity, batchInfo, status='AVAILABLE') => ({
  itemId, quantity:D(quantity), batchId:batchInfo ? 'batch-'+itemId : null,
  batch:batchInfo, status
});
const rows = () => ({
  items:[item('final','FINISHED_GOOD','PIECE'),item('wire','RAW_MATERIAL','METER'),item('connector','COMPONENT','PIECE')],
  boms:[{id:'bom1',status:'APPROVED',effectiveFrom:null,effectiveUntil:null,productProfile:{itemId:'final'},lines:[
    {componentItemId:'wire',quantity:D('1'),wastePercentage:D('0'),isOptional:false},
    {componentItemId:'connector',quantity:D('1'),wastePercentage:D('0'),isOptional:false},
  ]}],
  balances:[],reservations:[],
});
const project = (input) => buildMrpSnapshot(input,[{itemId:'final',quantity:'100'}],new Date('2026-11-23T00:00:00.000Z'));
const by = (r,id) => r.lines.find(v=>v.itemId===id);

test('approved counted batch can cover a planned component',()=>{
  const r=rows(); r.balances.push(balance('connector','100',batch('connector')));
  const result=previewMrp(project(r));
  assert.equal(by(result,'connector').uncovered,'0');
});

test('declared or merely ledgered meter stock does not cover demand',()=>{
  const r=rows(); r.balances.push(balance('wire','5000',batch('wire')));
  const result=previewMrp(project(r));
  assert.equal(by(result,'wire').uncovered,'100');
  assert.equal(by(result,'wire').uncertainStockExcluded,'5000');
});

test('non-batched counted inventory is uncertain until validated',()=>{
  const r=rows(); r.balances.push(balance('connector','100',null));
  const result=previewMrp(project(r));
  assert.equal(by(result,'connector').uncovered,'100');
  assert.equal(by(result,'connector').uncertainStockExcluded,'100');
});

test('rejected or quarantined batch is not usable',()=>{
  const r=rows();
  r.balances.push(balance('connector','50',batch('connector','REJECTED')));
  r.balances.push(balance('connector','50',batch('connector'),'QUARANTINE'));
  const result=previewMrp(project(r));
  assert.equal(by(result,'connector').uncovered,'100');
});

test('active reservations reduce covered count stock',()=>{
  const r=rows(); r.balances.push(balance('connector','100',batch('connector')));
  r.reservations.push({itemId:'connector',quantity:D('70')});
  const result=previewMrp(project(r));
  assert.equal(by(result,'connector').uncovered,'70');
});

test('batch linking a different item is rejected',()=>{
  const r=rows(); r.balances.push(balance('wire','100',batch('connector')));
  assert.throws(()=>project(r),/invalid item\/batch association/);
});

test('source rows are not mutated',()=>{
  const r=rows();r.balances.push(balance('wire','5000',batch('wire')));
  const before=JSON.stringify(r); project(r);
  assert.equal(JSON.stringify(r),before);
});

test('approved physical measurement covers only the certified quantity; overhang remains excluded',()=>{
  const r=rows();r.balances.push({...balance('wire','120',batch('wire')),measurements:[{status:'APPROVED',verifiedRemaining:D('95'),unverifiedBookQuantity:D('25')}]});
  const output=previewMrp(project(r));
  assert.equal(by(output,'wire').uncovered,'5');
  assert.equal(by(output,'wire').uncertainStockExcluded,'25');
});
test('stale certificate cannot inflate MRP availability',()=>{
  const r=rows();r.balances.push({...balance('wire','120',batch('wire')),measurements:[{status:'APPROVED',verifiedRemaining:D('95'),unverifiedBookQuantity:D('5')}]});
  assert.equal(by(previewMrp(project(r)),'wire').uncovered,'100');
});
