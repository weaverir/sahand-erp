const { test } = require('node:test');
const assert = require('node:assert/strict');
const { explodeBomPreview } = require('../modules/mrp/bom-explosion-preview.ts');

const items = [
  { id:'cable', sku:'CABLE', name:'کابل', baseUnit:'PIECE', itemType:'FINISHED_GOOD',isActive:true },
  { id:'braided', sku:'BRAIDED', name:'سیم بافته', baseUnit:'METER', itemType:'SEMI_FINISHED',isActive:true },
  { id:'wire', sku:'WIRE', name:'سیم خام', baseUnit:'METER', itemType:'RAW_MATERIAL',isActive:true },
  { id:'a', sku:'TYPE-A', name:'کانکتور A', baseUnit:'PIECE', itemType:'COMPONENT',isActive:true },
  { id:'c', sku:'TYPE-C', name:'کانکتور C', baseUnit:'PIECE', itemType:'COMPONENT',isActive:true },
];
const mk = (id, productId, components, status='ACTIVE', outputUnit='PIECE') => ({
  id, productId, status, version:1, outputQuantity:1, outputUnit, components,
});
const line = (itemId, quantity, unit, wastePercent=0) => ({ itemId,quantity,unit,wastePercent });
const root = mk('b1','cable',[line('braided',1,'METER'), line('a',1,'PIECE'),line('c',1,'PIECE')]);
const child = mk('b2','braided',[line('wire',1.03,'METER',2)],'ACTIVE','METER');
const input = {selectedBom:root,boms:[root,child],items,quantity:'100'};
const run = override => explodeBomPreview({...input,...override});

test('explodes nested manufactured BOM and aggregates raw materials',()=>{
  const res=run();
  assert.equal(res.complete,true);
  assert.equal(res.complete,true);
  assert.equal(res.rows.length,5);
  assert.equal(res.rawRequirements.find(x=>x.itemId==='wire').required,'105.06');
  assert.equal(res.rawRequirements.find(x=>x.itemId==='a').required,'100');
});
test('rounds countable parts up after waste per branch',()=>{
  const revised=mk('b1','cable',[line('a',1,'PIECE',2.5)]);
  assert.equal(run({selectedBom:revised,boms:[revised]}).rawRequirements[0].required,'103');
});
test('does not mutate the caller input',()=>{
  const before=JSON.stringify(input);
  run();
  assert.equal(JSON.stringify(input),before);
});
test('does not treat draft as production ready',()=>{
  const draft={...root,id:'draft',status:'DRAFT'};
  const res=run({selectedBom:draft});
  assert.equal(res.complete,false);
  assert.equal(res.complete,false);
});
test('does not silently expand manufactured component without approved BOM',()=>{
  const res=run({boms:[root]});
  assert.equal(res.complete,false);
  assert.ok(res.issues.some(x=>x.includes('BRAIDED')));
  assert.equal(res.rawRequirements.some(x=>x.itemId==='wire'),false);
});
test('refuses duplicate active BOM for same nested product',()=>{
  const duplicate={...child,id:'third',version:2};
  const res=run({boms:[root,child,duplicate]});
  assert.equal(res.complete,false);
});
test('detects graph cycle and terminates',()=>{
  const circular={...child,components:[line('cable',1,'PIECE')]};
  const res=run({boms:[root,circular]});
  assert.equal(res.complete,false);
  assert.ok(res.issues.some(x=>x.includes('چرخه')));
});
test('refuses fractional order quantities for countable products',()=>{
  assert.throws(()=>run({quantity:'2.5'}),/سازگار/);
});
test('rejects invalid waste and unit mismatches',()=>{
  const bad=mk('x','cable',[line('wire',1,'PIECE',120)]);
  assert.equal(run({selectedBom:bad,boms:[bad]}).complete,false);
});
test('aggregates same raw material across different branches',()=>{
  const updatedRoot={...root,components:[line('braided',1,'METER'),line('wire',0.5,'METER')]};
  const res=run({selectedBom:updatedRoot,boms:[updatedRoot,child]});
  assert.equal(res.complete,true);
  assert.equal(res.rawRequirements.find(x=>x.itemId==='wire').required,'155.06');
});
